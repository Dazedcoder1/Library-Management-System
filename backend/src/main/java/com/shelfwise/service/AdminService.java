package com.shelfwise.service;

import com.shelfwise.config.AppProperties;
import com.shelfwise.domain.*;
import com.shelfwise.gutenberg.GutenbergClient;
import com.shelfwise.gutenberg.GutenbergRecord;
import com.shelfwise.repository.*;
import com.shelfwise.web.ApiException;
import com.shelfwise.web.dto.Dtos.*;
import jakarta.persistence.criteria.Predicate;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Admin-only tools: the overview, audit log, review moderation, bulk catalogue changes and Gutenberg imports. */
@Service
public class AdminService {

    private final UserRepository users;
    private final BookRepository books;
    private final CopyRepository copies;
    private final BookTextRepository texts;
    private final ReadingProgressRepository progress;
    private final ReviewRepository reviews;
    private final ActivityRepository activities;
    private final BookService bookService;
    private final ActivityService activity;
    private final GutenbergClient gutenberg;
    private final PasswordEncoder encoder;
    private final Clock clock;
    private final ZoneId zone;

    public AdminService(UserRepository users, BookRepository books, CopyRepository copies, BookTextRepository texts,
                        ReadingProgressRepository progress, ReviewRepository reviews, ActivityRepository activities,
                        BookService bookService, ActivityService activity, GutenbergClient gutenberg,
                        PasswordEncoder encoder, Clock clock, AppProperties props) {
        this.users = users;
        this.books = books;
        this.copies = copies;
        this.texts = texts;
        this.progress = progress;
        this.reviews = reviews;
        this.activities = activities;
        this.bookService = bookService;
        this.activity = activity;
        this.gutenberg = gutenberg;
        this.encoder = encoder;
        this.clock = clock;
        this.zone = props.zone();
    }

    @Transactional(readOnly = true)
    public AdminOverview overview() {
        UserCounts userCounts = new UserCounts(users.count(), users.countByRole(Role.ADMIN),
                users.countByRole(Role.LIBRARIAN), users.countByRole(Role.MEMBER), users.countByStatus(UserStatus.SUSPENDED));
        BookCounts bookCounts = new BookCounts(books.count(), copies.count(),
                books.countByReadUrlStartingWith("https://www.gutenberg.org/ebooks/"), texts.count());
        ReadingCounts readingCounts = new ReadingCounts(progress.countReaders(), progress.count(),
                progress.countByFinishedAtIsNotNull());

        LocalDate today = LocalDate.ofInstant(clock.instant(), zone);
        LocalDate first = today.minusDays(29);
        Map<LocalDate, Long> days = new LinkedHashMap<>();
        for (LocalDate d = first; !d.isAfter(today); d = d.plusDays(1)) days.put(d, 0L);
        for (Instant at : users.createdSince(first.atStartOfDay(zone).toInstant())) {
            days.computeIfPresent(LocalDate.ofInstant(at, zone), (d, n) -> n + 1);
        }
        List<SignupDay> signups = days.entrySet().stream().map(e -> new SignupDay(e.getKey(), e.getValue())).toList();

        List<MostRead> mostRead = progress.mostRead(PageRequest.of(0, 5)).stream()
                .map(r -> new MostRead((Long) r[0], (String) r[1], (String) r[2], (String) r[3], ((Number) r[4]).longValue()))
                .toList();
        return new AdminOverview(userCounts, bookCounts, readingCounts, reviews.count(), signups, mostRead);
    }

    @Transactional(readOnly = true)
    public PageDto<ActivityDto> activity(String q, String action, int page, int size) {
        Specification<Activity> spec = (root, query, cb) -> {
            List<Predicate> where = new ArrayList<>();
            if (q != null && !q.isBlank()) {
                String like = "%" + q.strip().toLowerCase(Locale.ROOT) + "%";
                where.add(cb.or(cb.like(cb.lower(root.get("actorName")), like), cb.like(cb.lower(root.get("details")), like)));
            }
            if (action != null && !action.isBlank()) where.add(cb.equal(root.get("action"), action));
            return cb.and(where.toArray(Predicate[]::new));
        };
        Page<Activity> found = activities.findAll(spec, PageRequest.of(Math.max(page, 0), UserService.clamp(size),
                Sort.by(Sort.Order.desc("createdAt"), Sort.Order.desc("id"))));
        return PageDto.of(found, a -> new ActivityDto(a.getId(), a.getActorName(), a.getAction(), a.getDetails(), a.getCreatedAt()));
    }

    @Transactional(readOnly = true)
    public List<String> activityActions() {
        return activities.actions();
    }

    @Transactional(readOnly = true)
    public PageDto<AdminReviewDto> reviews(String q, Integer rating, int page, int size) {
        Page<Review> found = reviews.search(q == null ? "" : q.strip(), rating == null ? 0 : rating,
                PageRequest.of(Math.max(page, 0), UserService.clamp(size), Sort.by(Sort.Order.desc("createdAt"))));
        return PageDto.of(found, r -> new AdminReviewDto(r.getId(), r.getBook().getId(), r.getBook().getTitle(),
                r.getMember().getId(), r.getMember().getFullName(), r.getRating(), r.getComment(), r.getCreatedAt()));
    }

    @Transactional
    public void resetPassword(Long userId, PasswordResetRequest req, User actor) {
        User u = users.findById(userId).orElseThrow(() -> ApiException.notFound("Account"));
        u.setPasswordHash(encoder.encode(req.newPassword()));
        users.save(u);
        activity.record(actor, "PASSWORD_RESET", "set a new password for " + u.getFullName());
    }

    /** Runs one action over many books. Each book succeeds or fails on its own. */
    public BulkResult bulk(BulkBooksRequest req, User actor) {
        if (req.action() == BulkAction.SET_GENRE && (req.genre() == null || req.genre().isBlank())) {
            throw ApiException.badRequest("Pick a genre.");
        }
        int done = 0;
        int skipped = 0;
        List<String> errors = new ArrayList<>();
        for (Long id : req.ids().stream().distinct().toList()) {
            try {
                switch (req.action()) {
                    case DELETE -> bookService.delete(id, actor);
                    case SET_GENRE -> bookService.setGenre(id, req.genre().strip(), actor);
                    case ADD_COPY -> bookService.addCopies(id, new CopiesRequest(1, null), actor);
                }
                done++;
            } catch (ApiException e) {
                skipped++;
                if (errors.size() < 20) errors.add(titleOf(id) + ": " + e.getMessage());
            }
        }
        return new BulkResult(done, skipped, errors);
    }

    private String titleOf(Long id) {
        return books.findById(id).map(Book::getTitle).orElse("Book " + id);
    }

    /** Adds any public-domain book from Project Gutenberg by its ebook number. */
    @Transactional
    public BookDetail importGutenberg(GutenbergImportRequest req, User actor) {
        int gid = req.gutenbergId();
        String readUrl = "https://www.gutenberg.org/ebooks/" + gid;
        if (books.existsByReadUrl(readUrl)) throw ApiException.conflict("That book is already in the catalogue.");
        String rdf = gutenberg.fetchRdf(gid);
        GutenbergRecord r = rdf == null ? null : GutenbergRecord.parse(rdf);
        if (r == null) throw ApiException.notFound("Project Gutenberg book " + gid);
        if (!r.text()) throw ApiException.badRequest("That Project Gutenberg item isn't a book (it may be audio or a picture).");
        if (!r.publicDomain()) throw ApiException.badRequest("That book is still under copyright, so it can't be added.");
        BookRequest book = new BookRequest(null, r.title(), r.subtitle(), r.authors(), "Project Gutenberg", null,
                r.genre(), r.language(), null, r.description(), r.coverUrl(), r.tags(),
                req.copies() == null ? 1 : req.copies(), null, r.readUrl());
        Book created = bookService.create(book, actor);
        activity.record(actor, "BOOK_IMPORTED", "added " + r.title() + " from Project Gutenberg");
        return bookService.detail(created.getId(), actor);
    }
}
