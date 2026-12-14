package com.shelfwise.web;

import com.shelfwise.security.CurrentUser;
import com.shelfwise.service.BookService;
import com.shelfwise.service.CatalogueCsvService;
import com.shelfwise.web.dto.Dtos.*;
import jakarta.validation.Valid;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.List;

@RestController
@RequestMapping("/api")
public class BookController {

    static final String STAFF = "hasAnyRole('ADMIN','LIBRARIAN')";

    private final BookService books;
    private final CatalogueCsvService csv;
    private final CurrentUser current;

    public BookController(BookService books, CatalogueCsvService csv, CurrentUser current) {
        this.books = books;
        this.csv = csv;
        this.current = current;
    }

    @GetMapping("/books")
    public PageDto<BookSummary> search(@RequestParam(required = false) String q,
                                       @RequestParam(required = false) String genre,
                                       @RequestParam(required = false) String language,
                                       @RequestParam(required = false) Boolean available,
                                       @RequestParam(required = false) Integer yearFrom,
                                       @RequestParam(required = false) Integer yearTo,
                                       @RequestParam(required = false) String sort,
                                       @RequestParam(defaultValue = "0") int page,
                                       @RequestParam(defaultValue = "24") int size) {
        return books.search(new BookService.SearchQuery(q, genre, language, available, yearFrom, yearTo, sort, page, size));
    }

    @GetMapping("/books/genres")
    public List<GenreCount> genres() {
        return books.genres();
    }

    @GetMapping("/books/{id:\\d+}")
    public BookDetail get(@PathVariable Long id) {
        return books.detail(id, current.find().orElse(null));
    }

    @GetMapping("/books/{id:\\d+}/similar")
    public List<BookSummary> similar(@PathVariable Long id) {
        return books.similar(id);
    }

    @PostMapping("/books")
    @PreAuthorize(STAFF)
    @ResponseStatus(HttpStatus.CREATED)
    public BookDetail create(@Valid @RequestBody BookRequest req) {
        return books.createAndDescribe(req, current.get());
    }

    @PutMapping("/books/{id}")
    @PreAuthorize(STAFF)
    public BookDetail update(@PathVariable Long id, @Valid @RequestBody BookRequest req) {
        return books.update(id, req, current.get());
    }

    @DeleteMapping("/books/{id}")
    @PreAuthorize(STAFF)
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@PathVariable Long id) {
        books.delete(id, current.get());
    }

    @PostMapping("/books/{id}/copies")
    @PreAuthorize(STAFF)
    @ResponseStatus(HttpStatus.CREATED)
    public List<CopyDto> addCopies(@PathVariable Long id, @Valid @RequestBody CopiesRequest req) {
        return books.addCopies(id, req, current.get());
    }

    @PatchMapping("/copies/{id}")
    @PreAuthorize(STAFF)
    public CopyDto updateCopy(@PathVariable Long id, @Valid @RequestBody CopyUpdateRequest req) {
        return books.updateCopy(id, req, current.get());
    }

    @DeleteMapping("/copies/{id}")
    @PreAuthorize(STAFF)
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deleteCopy(@PathVariable Long id) {
        books.deleteCopy(id, current.get());
    }

    @GetMapping("/books/export")
    @PreAuthorize(STAFF)
    public ResponseEntity<byte[]> export() {
        byte[] body = ("﻿" + csv.export()).getBytes(StandardCharsets.UTF_8);
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"catalogue.csv\"")
                .contentType(new MediaType("text", "csv", StandardCharsets.UTF_8))
                .body(body);
    }

    @PostMapping(value = "/books/import", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @PreAuthorize(STAFF)
    public ImportResult importCsv(@RequestParam("file") MultipartFile file) throws IOException {
        if (file.isEmpty()) throw ApiException.badRequest("Choose a CSV file to import.");
        return csv.importCsv(file.getInputStream(), current.get());
    }

    @GetMapping("/books/{id:\\d+}/reviews")
    public List<ReviewDto> reviews(@PathVariable Long id) {
        return books.reviews(id, current.find().orElse(null));
    }

    @PostMapping("/books/{id}/reviews")
    public ReviewDto review(@PathVariable Long id, @Valid @RequestBody ReviewRequest req) {
        return books.upsertReview(id, req, current.requireActive());
    }

    @DeleteMapping("/reviews/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deleteReview(@PathVariable Long id) {
        books.deleteReview(id, current.get());
    }
}
