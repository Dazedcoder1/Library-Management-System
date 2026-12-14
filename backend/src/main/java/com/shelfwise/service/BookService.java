package com.shelfwise.service;

import com.shelfwise.domain.*;
import com.shelfwise.repository.*;
import com.shelfwise.web.ApiException;
import com.shelfwise.web.dto.Dtos.*;
import jakarta.persistence.criteria.*;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import com.shelfwise.storage.FileStorage;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.security.SecureRandom;
import java.time.Clock;
import java.time.Instant;
import java.util.*;

@Service
public class BookService {

    private static final SecureRandom RANDOM = new SecureRandom();
    private static final List<CopyStatus> STAFF_SETTABLE =
            List.of(CopyStatus.AVAILABLE, CopyStatus.DAMAGED, CopyStatus.LOST, CopyStatus.WITHDRAWN);

    private final BookRepository books;
    private final CopyRepository copies;
    private final LoanRepository loans;
    private final HoldRepository holds;
    private final ReviewRepository reviews;
    private final DtoMapper mapper;
    private final ActivityService activity;
    private final HoldService holdService;
    private final Clock clock;
    private final ReadingService reading;
    private final FileStorage storage;

    public BookService(BookRepository books, CopyRepository copies, LoanRepository loans, HoldRepository holds,
                       ReviewRepository reviews, DtoMapper mapper, ActivityService activity, HoldService holdService,
                       Clock clock, ReadingService reading, FileStorage storage) {
        this.reading = reading;
        this.storage = storage;
        this.books = books;
        this.copies = copies;
        this.loans = loans;
        this.holds = holds;
        this.reviews = reviews;
        this.mapper = mapper;
        this.activity = activity;
        this.holdService = holdService;
        this.clock = clock;
    }

    public record SearchQuery(String q, String genre, String language, Boolean available, Integer yearFrom,
                              Integer yearTo, String sort, int page, int size) {}

    @Transactional(readOnly = true)
    public PageDto<BookSummary> search(SearchQuery query) {
        Specification<Book> spec = (root, cq, cb) -> {
            List<Predicate> p = new ArrayList<>();
            if (query.q() != null && !query.q().isBlank()) {
                for (String word : query.q().trim().toLowerCase(Locale.ROOT).split("\\s+")) {
                    String like = "%" + word.replace("%", "").replace("_", "") + "%";
                    p.add(cb.or(cb.like(cb.lower(root.get("title")), like),
                            cb.like(cb.lower(root.get("authors")), like),
                            cb.like(cb.lower(cb.coalesce(root.get("subtitle"), "")), like),
                            cb.like(cb.lower(cb.coalesce(root.get("isbn"), "")), like),
                            cb.like(cb.lower(cb.coalesce(root.get("tags"), "")), like)));
                }
            }
            if (query.genre() != null && !query.genre().isBlank()) {
                p.add(cb.equal(cb.lower(root.get("genre")), query.genre().trim().toLowerCase(Locale.ROOT)));
            }
            if (query.language() != null && !query.language().isBlank()) {
                p.add(cb.equal(cb.lower(root.get("language")), query.language().trim().toLowerCase(Locale.ROOT)));
            }
            if (query.yearFrom() != null) p.add(cb.greaterThanOrEqualTo(root.get("publishedYear"), query.yearFrom()));
            if (query.yearTo() != null) p.add(cb.lessThanOrEqualTo(root.get("publishedYear"), query.yearTo()));
            if (Boolean.TRUE.equals(query.available())) {
                Subquery<Long> sq = cq.subquery(Long.class);
                Root<Copy> c = sq.from(Copy.class);
                sq.select(c.get("id")).where(cb.equal(c.get("book"), root), cb.equal(c.get("status"), CopyStatus.AVAILABLE));
                p.add(cb.exists(sq));
            }
            return cb.and(p.toArray(Predicate[]::new));
        };
        Sort sort = switch (query.sort() == null ? "recent" : query.sort()) {
            case "title" -> Sort.by("title").ascending();
            case "newest" -> Sort.by(Sort.Order.desc("publishedYear").nullsLast(), Sort.Order.asc("title"));
            case "popular" -> Sort.by(Sort.Order.desc("loanCount"), Sort.Order.asc("title"));
            case "rating" -> Sort.by(Sort.Order.desc("ratingAvg"), Sort.Order.desc("ratingCount"), Sort.Order.asc("title"));
            default -> Sort.by(Sort.Order.desc("createdAt"), Sort.Order.desc("id"));
        };
        Page<Book> page = books.findAll(spec, PageRequest.of(Math.max(query.page(), 0), UserService.clamp(query.size()), sort));
        List<BookSummary> content = mapper.bookSummaries(page.getContent());
        return new PageDto<>(content, page.getNumber(), page.getSize(), page.getTotalElements(), page.getTotalPages());
    }

    @Transactional(readOnly = true)
    public List<GenreCount> genres() {
        return books.countByGenre().stream()
                .map(r -> new GenreCount((String) r[0], ((Number) r[1]).longValue())).toList();
    }

    public Book require(Long id) {
        return books.findById(id).orElseThrow(() -> ApiException.notFound("Book"));
    }

    @Transactional(readOnly = true)
    public BookDetail detail(Long id, User viewer) {
        Book b = require(id);
        BookSummary s = mapper.bookSummary(b);
        List<CopyDto> copyDtos = copies.findByBookIdOrderByIdAsc(id).stream().map(mapper::copy).toList();
        HoldDto myHold = null;
        LoanDto myLoan = null;
        ReviewDto myReview = null;
        if (viewer != null) {
            myHold = holds.findFirstByBookIdAndMemberIdAndStatusIn(id, viewer.getId(), HoldService.ACTIVE)
                    .map(mapper::hold).orElse(null);
            myLoan = loans.findFirstByCopyBookIdAndMemberIdAndStatus(id, viewer.getId(), LoanStatus.ACTIVE)
                    .map(mapper::loan).orElse(null);
            myReview = reviews.findByBookIdAndMemberId(id, viewer.getId()).map(r -> mapper.review(r, viewer)).orElse(null);
        }
        return new BookDetail(s.id(), s.isbn(), s.title(), s.subtitle(), s.authors(), s.genre(), s.language(),
                s.publishedYear(), s.coverUrl(), s.totalCopies(), s.availableCopies(), s.averageRating(),
                s.ratingCount(), b.getPublisher(), b.getPages(), b.getDescription(), b.tagList(), b.getCreatedAt(),
                copyDtos, holds.countByBookIdAndStatus(id, HoldStatus.WAITING), myHold, myLoan, myReview, b.getReadUrl(),
                reading.readable(b), reading.isFavorite(id, viewer), reading.percentFor(id, viewer),
                b.getFileKey() == null ? null : new BookFileDto(b.getFileName(), b.getFileType(), b.getFileSize()));
    }

    @Transactional(readOnly = true)
    public List<BookSummary> similar(Long id) {
        Book b = require(id);
        String firstAuthor = b.getAuthors().split(",")[0].trim();
        return mapper.bookSummaries(books.findSimilar(id, b.getGenre() == null ? "" : b.getGenre(), firstAuthor,
                PageRequest.of(0, 6)));
    }

    @Transactional
    public Book create(BookRequest req, User actor) {
        Book b = new Book();
        apply(b, req);
        Instant now = clock.instant();
        b.setCreatedAt(now);
        b.setUpdatedAt(now);
        books.save(b);
        int count = req.copies() == null ? 1 : req.copies();
        addCopies(b, count, req.shelfLocation());
        if (actor != null) activity.record(actor, "BOOK_ADDED", "added " + b.getTitle() + " to the catalogue");
        return b;
    }

    @Transactional
    public BookDetail createAndDescribe(BookRequest req, User actor) {
        return detail(create(req, actor).getId(), actor);
    }

    @Transactional
    public void setGenre(Long id, String genre, User actor) {
        Book b = require(id);
        b.setGenre(genre);
        b.setUpdatedAt(clock.instant());
        activity.record(actor, "BOOK_UPDATED", "moved " + b.getTitle() + " to " + genre);
    }

    @Transactional
    public BookDetail update(Long id, BookRequest req, User actor) {
        Book b = require(id);
        String oldReadUrl = b.getReadUrl();
        apply(b, req);
        if (!java.util.Objects.equals(oldReadUrl, b.getReadUrl())) reading.dropText(id);
        b.setUpdatedAt(clock.instant());
        activity.record(actor, "BOOK_UPDATED", "updated " + b.getTitle());
        return detail(id, actor);
    }

    private void apply(Book b, BookRequest req) {
        String isbn = normalizeIsbn(req.isbn());
        if (isbn != null && !isbn.equals(b.getIsbn()) && books.existsByIsbn(isbn)) {
            throw ApiException.conflict("A book with this ISBN is already in the catalogue.");
        }
        b.setIsbn(isbn);
        b.setTitle(req.title().trim());
        b.setSubtitle(UserService.blankToNull(req.subtitle()));
        b.setAuthors(normalizeAuthors(req.authors()));
        b.setPublisher(UserService.blankToNull(req.publisher()));
        b.setPublishedYear(req.publishedYear());
        b.setGenre(UserService.blankToNull(req.genre()));
        b.setLanguage(UserService.blankToNull(req.language()));
        b.setPages(req.pages());
        b.setDescription(UserService.blankToNull(req.description()));
        b.setCoverUrl(UserService.blankToNull(req.coverUrl()));
        if (b.getCoverKey() != null && !Objects.equals(b.getCoverUrl(), FileService.COVER_PREFIX + b.getCoverKey())) {
            dropStored(b.getCoverKey());
            b.setCoverKey(null);
        }
        b.setReadUrl(UserService.blankToNull(req.readUrl()));
        b.setTagList(req.tags());
    }

    static String normalizeIsbn(String isbn) {
        if (isbn == null) return null;
        String cleaned = isbn.replaceAll("[^0-9Xx]", "").toUpperCase(Locale.ROOT);
        return cleaned.isEmpty() ? null : cleaned;
    }

    static String normalizeAuthors(String authors) {
        return String.join(", ", Arrays.stream(authors.split(",")).map(String::trim).filter(s -> !s.isEmpty()).toList());
    }

    @Transactional
    public void delete(Long id, User actor) {
        Book b = require(id);
        if (loans.existsByCopyBookIdAndStatus(id, LoanStatus.ACTIVE)) {
            throw ApiException.conflict("Some copies of this book are on loan. Wait until they are returned.");
        }
        List<Copy> bookCopies = copies.findByBookIdOrderByIdAsc(id);
        boolean hasHistory = bookCopies.stream()
                .anyMatch(c -> loans.findFirstByCopyIdAndStatus(c.getId(), LoanStatus.RETURNED).isPresent()
                        || loans.findFirstByCopyIdAndStatus(c.getId(), LoanStatus.LOST).isPresent());
        if (hasHistory) {
            throw ApiException.conflict("This book has lending history. Withdraw its copies instead of deleting it.");
        }
        reviews.findByBookIdOrderByCreatedAtDesc(id).forEach(reviews::delete);
        // Remove what points at the book first, so nothing loaded in this session still refers to it.
        holds.deleteAll(holds.findByBookIdAndStatusIn(id, EnumSet.allOf(HoldStatus.class)));
        copies.deleteAll(bookCopies);
        books.delete(b);
        dropStored(b.getCoverKey());
        dropStored(b.getFileKey());
        activity.record(actor, "BOOK_DELETED", "removed " + b.getTitle() + " from the catalogue");
    }

    private static final Logger log = LoggerFactory.getLogger(BookService.class);

    /** Removes an uploaded cover or book file; a failure is logged, not shown. */
    private void dropStored(String key) {
        if (key == null) return;
        try {
            storage.delete(key);
        } catch (RuntimeException e) {
            log.warn("Could not delete stored file {}: {}", key, e.getMessage());
        }
    }

    // ---- copies ----

    private List<Copy> addCopies(Book b, int count, String shelfLocation) {
        List<Copy> created = new ArrayList<>();
        for (int i = 0; i < count; i++) {
            Copy c = new Copy();
            c.setBook(b);
            c.setBarcode(newBarcode());
            c.setStatus(CopyStatus.AVAILABLE);
            c.setShelfLocation(UserService.blankToNull(shelfLocation));
            c.setAcquiredAt(clock.instant());
            created.add(copies.save(c));
        }
        // New copies can go straight to people waiting in the queue.
        created.forEach(holdService::releaseCopy);
        return created;
    }

    @Transactional
    public List<CopyDto> addCopies(Long bookId, CopiesRequest req, User actor) {
        Book b = require(bookId);
        List<Copy> created = addCopies(b, req.count(), req.shelfLocation());
        activity.record(actor, "COPIES_ADDED", "added " + req.count() + (req.count() == 1 ? " copy" : " copies")
                + " of " + b.getTitle());
        return created.stream().map(mapper::copy).toList();
    }

    private String newBarcode() {
        for (int i = 0; i < 50; i++) {
            String code = "BC" + (1000000 + RANDOM.nextInt(9000000));
            if (!copies.existsByBarcode(code)) return code;
        }
        throw new IllegalStateException("Couldn't find a free barcode");
    }

    @Transactional
    public CopyDto updateCopy(Long copyId, CopyUpdateRequest req, User actor) {
        Copy c = copies.findById(copyId).orElseThrow(() -> ApiException.notFound("Copy"));
        if (req.status() != null && req.status() != c.getStatus()) {
            if (!STAFF_SETTABLE.contains(req.status())) {
                throw ApiException.badRequest("Use checkout, return or holds to change that status.");
            }
            if (c.getStatus() == CopyStatus.ON_LOAN) {
                throw ApiException.conflict("This copy is on loan. Return it or mark the loan lost first.");
            }
            if (c.getStatus() == CopyStatus.ON_HOLD_SHELF) {
                holds.findFirstByCopyIdAndStatus(c.getId(), HoldStatus.READY).ifPresent(h -> {
                    h.setStatus(HoldStatus.WAITING);
                    h.setCopy(null);
                    h.setReadyAt(null);
                    h.setExpiresAt(null);
                });
            }
            c.setStatus(req.status());
            if (req.status() == CopyStatus.AVAILABLE) holdService.releaseCopy(c);
            activity.record(actor, "COPY_STATUS", "marked copy " + c.getBarcode() + " of " + c.getBook().getTitle()
                    + " as " + req.status().name().toLowerCase(Locale.ROOT).replace('_', ' '));
        }
        if (req.shelfLocation() != null) c.setShelfLocation(UserService.blankToNull(req.shelfLocation()));
        return mapper.copy(c);
    }

    @Transactional
    public void deleteCopy(Long copyId, User actor) {
        Copy c = copies.findById(copyId).orElseThrow(() -> ApiException.notFound("Copy"));
        if (c.getStatus() == CopyStatus.ON_LOAN) throw ApiException.conflict("This copy is on loan.");
        if (loans.findFirstByCopyIdAndStatus(c.getId(), LoanStatus.RETURNED).isPresent()
                || loans.findFirstByCopyIdAndStatus(c.getId(), LoanStatus.LOST).isPresent()) {
            throw ApiException.conflict("This copy has lending history. Mark it withdrawn instead.");
        }
        holds.findFirstByCopyIdAndStatus(c.getId(), HoldStatus.READY).ifPresent(h -> {
            h.setStatus(HoldStatus.WAITING);
            h.setCopy(null);
            h.setReadyAt(null);
            h.setExpiresAt(null);
        });
        copies.delete(c);
        activity.record(actor, "COPY_DELETED", "deleted copy " + c.getBarcode() + " of " + c.getBook().getTitle());
    }

    // ---- reviews ----

    @Transactional(readOnly = true)
    public List<ReviewDto> reviews(Long bookId, User viewer) {
        require(bookId);
        return reviews.findByBookIdOrderByCreatedAtDesc(bookId).stream().map(r -> mapper.review(r, viewer)).toList();
    }

    @Transactional
    public ReviewDto upsertReview(Long bookId, ReviewRequest req, User member) {
        Book b = require(bookId);
        Review r = reviews.findByBookIdAndMemberId(bookId, member.getId()).orElseGet(() -> {
            Review created = new Review();
            created.setBook(b);
            created.setMember(member);
            return created;
        });
        r.setRating(req.rating());
        r.setComment(UserService.blankToNull(req.comment()));
        r.setCreatedAt(clock.instant());
        reviews.saveAndFlush(r);
        refreshRating(b);
        return mapper.review(r, member);
    }

    @Transactional
    public void deleteReview(Long reviewId, User actor) {
        Review r = reviews.findById(reviewId).orElseThrow(() -> ApiException.notFound("Review"));
        if (!actor.isStaff() && !r.getMember().getId().equals(actor.getId())) {
            throw ApiException.forbidden("You can only delete your own review.");
        }
        Book b = r.getBook();
        reviews.delete(r);
        reviews.flush();
        refreshRating(b);
    }

    private void refreshRating(Book b) {
        Object[] row = reviews.stats(b.getId()).getFirst();
        b.setRatingAvg(((Number) row[0]).doubleValue());
        b.setRatingCount(((Number) row[1]).intValue());
    }
}
