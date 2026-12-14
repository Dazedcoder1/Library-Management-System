package com.shelfwise.web;

import com.shelfwise.security.CurrentUser;
import com.shelfwise.service.FileService;
import com.shelfwise.storage.FileNames;
import com.shelfwise.storage.FileStorage;
import com.shelfwise.web.dto.Dtos.BookDetail;
import com.shelfwise.web.dto.Dtos.FileLink;
import com.shelfwise.web.dto.Dtos.StorageStatus;
import org.springframework.core.io.InputStreamResource;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.net.URI;
import java.util.concurrent.TimeUnit;

@RestController
@RequestMapping("/api")
public class FileController {

    private static final String STAFF = BookController.STAFF;

    private final FileService files;
    private final CurrentUser current;

    public FileController(FileService files, CurrentUser current) {
        this.files = files;
        this.current = current;
    }

    @PostMapping(value = "/books/{id}/cover", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @PreAuthorize(STAFF)
    public BookDetail uploadCover(@PathVariable Long id, @RequestParam("file") MultipartFile file) {
        return files.uploadCover(id, file, current.get());
    }

    @PostMapping(value = "/books/{id}/file", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @PreAuthorize(STAFF)
    public BookDetail uploadBookFile(@PathVariable Long id, @RequestParam("file") MultipartFile file) {
        return files.uploadBookFile(id, file, current.get());
    }

    @DeleteMapping("/books/{id}/file")
    @PreAuthorize(STAFF)
    public BookDetail removeBookFile(@PathVariable Long id) {
        return files.removeBookFile(id, current.get());
    }

    /** A short-lived download link for a signed-in reader. */
    @GetMapping("/books/{id}/file")
    public FileLink bookFileLink(@PathVariable Long id) {
        current.requireActive();
        return files.bookFileLink(id);
    }

    /** Uploaded covers: public, like the rest of the catalogue. */
    @GetMapping("/files/covers/{name:.+}")
    public ResponseEntity<?> cover(@PathVariable String name) {
        String key = "covers/" + name;
        if (name.contains("/") || name.contains("..")) throw ApiException.notFound("Cover");
        FileStorage storage = files.storage();
        var presigned = storage.presignedUrl(key, null, files.coverContentType(key), FileService.COVER_LINK_TTL);
        if (presigned.isPresent()) {
            return ResponseEntity.status(HttpStatus.FOUND).location(URI.create(presigned.get()))
                    .cacheControl(CacheControl.maxAge(50, TimeUnit.MINUTES).cachePrivate()).build();
        }
        return stream(storage, key, files.coverContentType(key), null,
                CacheControl.maxAge(30, TimeUnit.DAYS).cachePublic().immutable());
    }

    /** Downloads through the server, for links made when files are kept on the server. */
    @GetMapping("/files/download")
    public ResponseEntity<InputStreamResource> download(@RequestParam String key, @RequestParam String name,
                                                        @RequestParam long exp, @RequestParam String sig) {
        if (!files.validDownload(key, name, exp, sig)) {
            throw ApiException.forbidden("This download link has expired. Open the book again to get a new one.");
        }
        String type = switch (FileNames.extension(name)) {
            case "pdf" -> "application/pdf";
            case "epub" -> "application/epub+zip";
            case "txt" -> "text/plain; charset=utf-8";
            default -> "application/octet-stream";
        };
        return stream(files.storage(), key, type, name, CacheControl.noStore());
    }

    @GetMapping("/admin/storage")
    @PreAuthorize("hasRole('ADMIN')")
    public StorageStatus storage() {
        return files.status();
    }

    private static ResponseEntity<InputStreamResource> stream(FileStorage storage, String key, String type,
                                                              String downloadName, CacheControl cache) {
        try {
            var body = new InputStreamResource(storage.open(key));
            var res = ResponseEntity.ok().cacheControl(cache)
                    .header(HttpHeaders.CONTENT_TYPE, type)
                    .header("X-Content-Type-Options", "nosniff");
            if (downloadName != null) res.header(HttpHeaders.CONTENT_DISPOSITION, FileNames.attachment(downloadName));
            return res.body(body);
        } catch (FileStorage.StoredFileMissingException e) {
            throw ApiException.notFound("File");
        }
    }
}
