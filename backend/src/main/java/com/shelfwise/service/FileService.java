package com.shelfwise.service;

import com.shelfwise.config.AppProperties;
import com.shelfwise.domain.Book;
import com.shelfwise.domain.User;
import com.shelfwise.repository.BookRepository;
import com.shelfwise.storage.FileNames;
import com.shelfwise.storage.FileStorage;
import com.shelfwise.web.ApiException;
import com.shelfwise.web.dto.Dtos.BookDetail;
import com.shelfwise.web.dto.Dtos.FileLink;
import com.shelfwise.web.dto.Dtos.StorageStatus;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.io.IOException;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.HexFormat;
import java.util.Map;
import java.util.Objects;

/** Book covers and book files uploaded by staff, kept in {@link FileStorage}. */
@Service
public class FileService {

    private static final Logger log = LoggerFactory.getLogger(FileService.class);

    public static final long MAX_COVER_BYTES = 5L * 1024 * 1024;
    public static final long MAX_BOOK_FILE_BYTES = 50L * 1024 * 1024;
    public static final Duration LINK_TTL = Duration.ofMinutes(15);
    public static final Duration COVER_LINK_TTL = Duration.ofHours(1);
    static final String COVER_PREFIX = "/api/files/";

    private static final Map<String, String> COVER_TYPES = Map.of(
            "jpg", "image/jpeg", "jpeg", "image/jpeg", "png", "image/png", "webp", "image/webp", "gif", "image/gif");
    private static final Map<String, String> BOOK_TYPES = Map.of(
            "pdf", "application/pdf", "epub", "application/epub+zip", "txt", "text/plain; charset=utf-8");

    private final FileStorage storage;
    private final BookRepository books;
    private final ActivityService activity;
    private final BookService bookService;
    private final Clock clock;
    private final byte[] signingKey;
    private final SecureRandom random = new SecureRandom();

    public FileService(FileStorage storage, BookRepository books, ActivityService activity, BookService bookService,
                       Clock clock, AppProperties props) {
        this.storage = storage;
        this.books = books;
        this.activity = activity;
        this.bookService = bookService;
        this.clock = clock;
        this.signingKey = ("files|" + props.jwtSecret()).getBytes(StandardCharsets.UTF_8);
    }

    // ---- covers ----

    @Transactional
    public BookDetail uploadCover(Long bookId, MultipartFile file, User actor) {
        Book b = bookService.require(bookId);
        byte[] data = read(file, MAX_COVER_BYTES, "5 MB");
        String ext = FileNames.extension(file.getOriginalFilename());
        if (ext.equals("jpeg")) ext = "jpg";
        String type = COVER_TYPES.get(ext);
        if (type == null || !looksLikeImage(data, ext)) {
            throw ApiException.badRequest("Choose a JPEG, PNG, WebP or GIF picture for the cover.");
        }
        String key = "covers/" + b.getId() + "-" + token() + "." + ext;
        storage.put(key, data, type);
        String old = b.getCoverKey();
        b.setCoverKey(key);
        b.setCoverUrl(COVER_PREFIX + key);
        b.setUpdatedAt(Instant.now(clock));
        if (old != null) quietlyDelete(old);
        activity.record(actor, "COVER_UPLOADED", "uploaded a cover for " + b.getTitle());
        return bookService.detail(bookId, actor);
    }

    // ---- book files ----

    @Transactional
    public BookDetail uploadBookFile(Long bookId, MultipartFile file, User actor) {
        Book b = bookService.require(bookId);
        byte[] data = read(file, MAX_BOOK_FILE_BYTES, "50 MB");
        String ext = FileNames.extension(file.getOriginalFilename());
        String type = BOOK_TYPES.get(ext);
        if (type == null || !looksLikeBookFile(data, ext)) {
            throw ApiException.badRequest("Choose a PDF, EPUB or plain text file.");
        }
        String name = FileNames.safe(file.getOriginalFilename());
        String key = "books/" + b.getId() + "-" + token() + "/" + name;
        storage.put(key, data, type);
        String old = b.getFileKey();
        b.setFileKey(key);
        b.setFileName(name);
        b.setFileType(type);
        b.setFileSize((long) data.length);
        b.setUpdatedAt(Instant.now(clock));
        if (old != null) quietlyDelete(old);
        activity.record(actor, "BOOK_FILE_UPLOADED", "added the file " + name + " to " + b.getTitle());
        return bookService.detail(bookId, actor);
    }

    @Transactional
    public BookDetail removeBookFile(Long bookId, User actor) {
        Book b = bookService.require(bookId);
        if (b.getFileKey() == null) throw ApiException.notFound("Book file");
        quietlyDelete(b.getFileKey());
        String name = b.getFileName();
        b.setFileKey(null);
        b.setFileName(null);
        b.setFileType(null);
        b.setFileSize(null);
        b.setUpdatedAt(Instant.now(clock));
        activity.record(actor, "BOOK_FILE_REMOVED", "removed the file " + name + " from " + b.getTitle());
        return bookService.detail(bookId, actor);
    }

    /** A short-lived link that downloads the book's file. Only for signed-in people. */
    @Transactional(readOnly = true)
    public FileLink bookFileLink(Long bookId) {
        Book b = bookService.require(bookId);
        if (b.getFileKey() == null) throw ApiException.notFound("Book file");
        Instant expires = Instant.now(clock).plus(LINK_TTL);
        String url = storage.presignedUrl(b.getFileKey(), b.getFileName(), b.getFileType(), LINK_TTL)
                .orElseGet(() -> localDownloadUrl(b.getFileKey(), b.getFileName(), expires));
        return new FileLink(url, b.getFileName(), b.getFileType(), b.getFileSize(), expires);
    }

    // ---- serving ----

    public String coverContentType(String key) {
        return COVER_TYPES.getOrDefault(FileNames.extension(key), "application/octet-stream");
    }

    public FileStorage storage() {
        return storage;
    }

    public StorageStatus status() {
        return new StorageStatus(storage.kind(), storage.location(), books.countByFileKeyIsNotNull(),
                books.countByCoverKeyIsNotNull());
    }

    private String localDownloadUrl(String key, String name, Instant expires) {
        long exp = expires.getEpochSecond();
        return "/api/files/download?key=" + enc(key) + "&name=" + enc(name) + "&exp=" + exp
                + "&sig=" + sign(key, name, exp);
    }

    /** Checks a link made by {@link #localDownloadUrl}. */
    public boolean validDownload(String key, String name, long exp, String sig) {
        if (key == null || name == null || sig == null) return false;
        if (Instant.now(clock).getEpochSecond() > exp) return false;
        return MessageDigest.isEqual(sign(key, name, exp).getBytes(StandardCharsets.UTF_8),
                sig.getBytes(StandardCharsets.UTF_8));
    }

    private String sign(String key, String name, long exp) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(signingKey, "HmacSHA256"));
            byte[] h = mac.doFinal((key + "\n" + name + "\n" + exp).getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(h);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    // ---- helpers ----

    private static byte[] read(MultipartFile file, long max, String label) {
        if (file == null || file.isEmpty()) throw ApiException.badRequest("Choose a file to upload.");
        if (file.getSize() > max) throw ApiException.badRequest("That file is too large. The limit is " + label + ".");
        try {
            return file.getBytes();
        } catch (IOException e) {
            throw ApiException.badRequest("Could not read that file.");
        }
    }

    static boolean looksLikeImage(byte[] d, String ext) {
        return switch (ext) {
            case "jpg" -> starts(d, 0xFF, 0xD8, 0xFF);
            case "png" -> starts(d, 0x89, 'P', 'N', 'G');
            case "gif" -> starts(d, 'G', 'I', 'F', '8');
            case "webp" -> starts(d, 'R', 'I', 'F', 'F') && d.length > 12 && d[8] == 'W' && d[9] == 'E' && d[10] == 'B' && d[11] == 'P';
            default -> false;
        };
    }

    static boolean looksLikeBookFile(byte[] d, String ext) {
        return switch (ext) {
            case "pdf" -> starts(d, '%', 'P', 'D', 'F');
            case "epub" -> starts(d, 'P', 'K', 3, 4);
            case "txt" -> {
                for (int i = 0; i < Math.min(d.length, 4096); i++) if (d[i] == 0) yield false;
                yield true;
            }
            default -> false;
        };
    }

    private static boolean starts(byte[] d, int... magic) {
        if (d.length < magic.length) return false;
        for (int i = 0; i < magic.length; i++) if ((d[i] & 0xFF) != magic[i]) return false;
        return true;
    }

    private String token() {
        byte[] b = new byte[6];
        random.nextBytes(b);
        return HexFormat.of().formatHex(b);
    }

    private void quietlyDelete(String key) {
        try {
            storage.delete(key);
        } catch (RuntimeException e) {
            log.warn("Could not delete stored file {}: {}", key, e.getMessage());
        }
    }

    private static String enc(String s) {
        return URLEncoder.encode(s, StandardCharsets.UTF_8);
    }
}
