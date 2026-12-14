package com.shelfwise.service;

import com.shelfwise.config.AppProperties;
import com.shelfwise.domain.*;
import com.shelfwise.gutenberg.GutenbergClient;
import com.shelfwise.gutenberg.GutenbergText;
import com.shelfwise.repository.*;
import com.shelfwise.web.ApiException;
import com.shelfwise.web.dto.Dtos.*;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.GZIPInputStream;
import java.util.zip.GZIPOutputStream;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** The in-app reader: book texts, reading progress, saved books and reading goals. */
@Service
public class ReadingService {

    private static final Pattern GUTENBERG_URL = Pattern.compile("^https://www\\.gutenberg\\.org/ebooks/(\\d{1,8})/?$");
    /** A finished book is one read to at least this percent. */
    private static final BigDecimal FINISHED = new BigDecimal("98");
    private static final int CACHE_SIZE = 24;

    private final BookRepository books;
    private final BookTextRepository texts;
    private final ReadingProgressRepository progress;
    private final FavoriteRepository favorites;
    private final UserRepository users;
    private final SettingsService settings;
    private final GutenbergClient gutenberg;
    private final DtoMapper mapper;
    private final Clock clock;
    private final ZoneId zone;
    /** Recently opened texts, so page turns don't unzip the same book again. */
    private final Map<Long, BookTextDto> cache = new LinkedHashMap<>(CACHE_SIZE, 0.75f, true) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<Long, BookTextDto> eldest) {
            return size() > CACHE_SIZE;
        }
    };

    public ReadingService(BookRepository books, BookTextRepository texts, ReadingProgressRepository progress,
                          FavoriteRepository favorites, UserRepository users, SettingsService settings,
                          GutenbergClient gutenberg, DtoMapper mapper, Clock clock, AppProperties props) {
        this.books = books;
        this.texts = texts;
        this.progress = progress;
        this.favorites = favorites;
        this.users = users;
        this.settings = settings;
        this.gutenberg = gutenberg;
        this.mapper = mapper;
        this.clock = clock;
        this.zone = props.zone();
    }

    /** The Project Gutenberg ebook number behind a book's read-online link, if it has one. */
    public static Optional<Integer> gutenbergId(Book b) {
        if (b.getReadUrl() == null) return Optional.empty();
        Matcher m = GUTENBERG_URL.matcher(b.getReadUrl().strip());
        return m.matches() ? Optional.of(Integer.parseInt(m.group(1))) : Optional.empty();
    }

    public boolean readable(Book b) {
        return settings.current().isReaderEnabled() && gutenbergId(b).isPresent();
    }

    // ---- texts ----

    public BookTextDto text(Long bookId) {
        Book b = books.findById(bookId).orElseThrow(() -> ApiException.notFound("Book"));
        if (!settings.current().isReaderEnabled()) {
            throw ApiException.forbidden("The library has turned off reading in the app.");
        }
        int gid = gutenbergId(b).orElseThrow(() ->
                new ApiException(HttpStatus.NOT_FOUND, "This book has no free edition to read in the app."));
        synchronized (cache) {
            BookTextDto hit = cache.get(bookId);
            if (hit != null) return hit;
        }
        BookText stored = texts.findById(bookId).orElse(null);
        String body;
        String source;
        if (stored != null) {
            body = gunzip(stored.getContent());
            source = stored.getSourceUrl();
        } else {
            String raw = gutenberg.fetchText(gid);
            if (raw == null) {
                throw new ApiException(HttpStatus.NOT_FOUND, "Project Gutenberg has no plain-text edition of this book.");
            }
            body = GutenbergText.body(raw);
            source = "https://www.gutenberg.org/ebooks/" + gid;
            save(new BookText(bookId, gzip(body), body.length(), source, clock.instant()));
        }
        List<ChapterDto> chapters = GutenbergText.chapters(body).stream()
                .map(c -> new ChapterDto(c.title(), c.offset())).toList();
        BookTextDto dto = new BookTextDto(bookId, b.getTitle(), b.getAuthors(), body, chapters, source);
        synchronized (cache) {
            cache.put(bookId, dto);
        }
        return dto;
    }

    private void save(BookText t) {
        try {
            texts.saveAndFlush(t);
        } catch (DataIntegrityViolationException e) {
            // Someone else opened the same book at the same moment and saved it first.
        }
    }

    /** Throws away a stored text, for example after a book's read-online link changed. */
    @Transactional
    public void dropText(Long bookId) {
        if (texts.existsById(bookId)) texts.deleteById(bookId);
        forget(bookId);
    }

    public void forget(Long bookId) {
        synchronized (cache) {
            cache.remove(bookId);
        }
    }

    static byte[] gzip(String s) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (GZIPOutputStream gz = new GZIPOutputStream(out)) {
            gz.write(s.getBytes(StandardCharsets.UTF_8));
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
        return out.toByteArray();
    }

    static String gunzip(byte[] bytes) {
        try (GZIPInputStream in = new GZIPInputStream(new ByteArrayInputStream(bytes))) {
            return new String(in.readAllBytes(), StandardCharsets.UTF_8);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    // ---- storing texts ahead of time ----

    private final java.util.concurrent.ExecutorService worker = java.util.concurrent.Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "book-text-download");
        t.setDaemon(true);
        return t;
    });
    private volatile boolean running;
    private volatile int queued;
    private volatile int done;
    private volatile int failed;
    private volatile String lastError;

    public TextStoreStatus textStatus() {
        return new TextStoreStatus(books.countByReadUrlStartingWith("https://www.gutenberg.org/ebooks/"), texts.count(),
                running, queued, done, failed, lastError);
    }

    /** Downloads and stores the texts of up to {@code limit} free books, one at a time, in the background. */
    public synchronized TextStoreStatus storeTexts(int limit) {
        if (running) throw ApiException.conflict("Books are already being downloaded. Wait for that to finish.");
        List<Long> ids = books.freeBooksWithoutText(org.springframework.data.domain.PageRequest.of(0, limit));
        running = !ids.isEmpty();
        queued = ids.size();
        done = 0;
        failed = 0;
        lastError = null;
        if (running) {
            worker.submit(() -> {
                try {
                    for (Long id : ids) {
                        try {
                            text(id);
                            done++;
                        } catch (RuntimeException e) {
                            failed++;
                            lastError = e.getMessage();
                        }
                        Thread.sleep(1500); // be gentle with Project Gutenberg
                    }
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                } finally {
                    running = false;
                }
            });
        }
        return textStatus();
    }

    // ---- progress ----

    @Transactional
    public ReadingDto saveProgress(Long bookId, ProgressRequest req, User reader) {
        Book b = books.findById(bookId).orElseThrow(() -> ApiException.notFound("Book"));
        Instant now = clock.instant();
        ReadingProgress p = progress.findByUserIdAndBookId(reader.getId(), bookId).orElseGet(() -> {
            ReadingProgress fresh = new ReadingProgress();
            fresh.setUser(reader);
            fresh.setBook(b);
            fresh.setStartedAt(now);
            return fresh;
        });
        BigDecimal percent = req.percent().setScale(2, RoundingMode.HALF_UP);
        p.setPosition(req.position());
        p.setPercent(percent);
        p.setUpdatedAt(now);
        if (percent.compareTo(FINISHED) >= 0 && p.getFinishedAt() == null) p.setFinishedAt(now);
        return toDto(progress.save(p));
    }

    @Transactional(readOnly = true)
    public List<ReadingDto> myReading(User reader) {
        return progress.findForUser(reader.getId()).stream().map(ReadingService::toDto).toList();
    }

    @Transactional
    public void removeProgress(Long bookId, User reader) {
        progress.findByUserIdAndBookId(reader.getId(), bookId).ifPresent(progress::delete);
    }

    @Transactional(readOnly = true)
    public Double percentFor(Long bookId, User reader) {
        if (reader == null) return null;
        return progress.findByUserIdAndBookId(reader.getId(), bookId).map(p -> p.getPercent().doubleValue()).orElse(null);
    }

    private static ReadingDto toDto(ReadingProgress p) {
        Book b = p.getBook();
        return new ReadingDto(b.getId(), b.getTitle(), b.getAuthors(), b.getCoverUrl(), b.getGenre(), p.getPosition(),
                p.getPercent().doubleValue(), p.getStartedAt(), p.getUpdatedAt(), p.getFinishedAt());
    }

    // ---- saved books ----

    @Transactional
    public void favorite(Long bookId, User member, boolean on) {
        if (!books.existsById(bookId)) throw ApiException.notFound("Book");
        Favorite.Key key = new Favorite.Key(member.getId(), bookId);
        if (on && !favorites.existsById(key)) favorites.save(new Favorite(member.getId(), bookId, clock.instant()));
        if (!on) favorites.deleteById(key);
    }

    @Transactional(readOnly = true)
    public boolean isFavorite(Long bookId, User member) {
        return member != null && favorites.existsByUserIdAndBookId(member.getId(), bookId);
    }

    @Transactional(readOnly = true)
    public List<BookSummary> favorites(User member) {
        List<Long> ids = favorites.findByUserIdOrderByCreatedAtDesc(member.getId()).stream().map(Favorite::getBookId).toList();
        Map<Long, Book> byId = new LinkedHashMap<>();
        books.findAllById(ids).forEach(b -> byId.put(b.getId(), b));
        return mapper.bookSummaries(ids.stream().map(byId::get).filter(java.util.Objects::nonNull).toList());
    }

    // ---- goals ----

    @Transactional(readOnly = true)
    public ReadingStats stats(User member) {
        Instant yearStart = LocalDate.now(clock.withZone(zone)).withDayOfYear(1).atStartOfDay(zone).toInstant();
        User fresh = users.findById(member.getId()).orElse(member);
        return new ReadingStats(fresh.getReadingGoal(),
                progress.countByUserIdAndFinishedAtGreaterThanEqual(member.getId(), yearStart),
                progress.countByUserIdAndFinishedAtIsNotNull(member.getId()),
                progress.countByUserIdAndFinishedAtIsNull(member.getId()),
                favorites.countByUserId(member.getId()));
    }

    @Transactional
    public ReadingStats setGoal(GoalRequest req, User member) {
        User u = users.findById(member.getId()).orElseThrow(() -> ApiException.notFound("Account"));
        u.setReadingGoal(req.goal());
        users.save(u);
        return stats(u);
    }
}
