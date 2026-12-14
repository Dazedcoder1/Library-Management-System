package com.shelfwise.service;

import com.shelfwise.domain.Book;
import com.shelfwise.domain.User;
import com.shelfwise.repository.BookRepository;
import com.shelfwise.repository.CopyRepository;
import com.shelfwise.web.ApiException;
import com.shelfwise.web.dto.Dtos.BookRequest;
import com.shelfwise.web.dto.Dtos.ImportResult;
import jakarta.validation.ConstraintViolation;
import jakarta.validation.Validator;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.*;

/** CSV import and export of the catalogue. Tags are separated by semicolons inside their column. */
@Service
public class CatalogueCsvService {

    public static final List<String> HEADER = List.of("isbn", "title", "subtitle", "authors", "publisher",
            "publishedYear", "genre", "language", "pages", "description", "coverUrl", "tags", "copies", "readUrl");

    private final BookRepository books;
    private final CopyRepository copies;
    private final BookService bookService;
    private final ActivityService activity;
    private final Validator validator;

    public CatalogueCsvService(BookRepository books, CopyRepository copies, BookService bookService,
                               ActivityService activity, Validator validator) {
        this.books = books;
        this.copies = copies;
        this.bookService = bookService;
        this.activity = activity;
        this.validator = validator;
    }

    @Transactional(readOnly = true)
    public String export() {
        StringBuilder out = new StringBuilder(String.join(",", HEADER)).append("\r\n");
        List<Book> all = books.findAll(Sort.by("title"));
        Map<Long, long[]> counts = new HashMap<>();
        if (!all.isEmpty()) {
            for (Object[] r : copies.countsForBooks(all.stream().map(Book::getId).toList())) {
                counts.put((Long) r[0], new long[]{((Number) r[1]).longValue()});
            }
        }
        for (Book b : all) {
            List<String> row = Arrays.asList(b.getIsbn(), b.getTitle(), b.getSubtitle(), b.getAuthors(),
                    b.getPublisher(), str(b.getPublishedYear()), b.getGenre(), b.getLanguage(), str(b.getPages()),
                    b.getDescription(), b.getCoverUrl(), b.getTags(),
                    String.valueOf(counts.getOrDefault(b.getId(), new long[]{0})[0]), b.getReadUrl());
            out.append(String.join(",", row.stream().map(CatalogueCsvService::quote).toList())).append("\r\n");
        }
        return out.toString();
    }

    @Transactional
    public ImportResult importCsv(InputStream in, User actor) throws IOException {
        List<List<String>> rows = parse(new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8)));
        if (rows.isEmpty()) throw ApiException.badRequest("The file is empty.");
        List<String> header = rows.getFirst().stream().map(h -> h.replace("﻿", "").trim()).toList();
        Map<String, Integer> col = new HashMap<>();
        for (int i = 0; i < header.size(); i++) col.put(header.get(i).toLowerCase(Locale.ROOT), i);
        if (!col.containsKey("title") || !col.containsKey("authors")) {
            throw ApiException.badRequest("The first row must be a header with at least 'title' and 'authors' columns.");
        }
        int imported = 0, skipped = 0;
        List<String> errors = new ArrayList<>();
        Set<String> seenIsbns = new HashSet<>();
        for (int r = 1; r < rows.size(); r++) {
            List<String> row = rows.get(r);
            if (row.stream().allMatch(String::isBlank)) continue;
            int line = r + 1;
            try {
                String isbn = BookService.normalizeIsbn(get(row, col, "isbn"));
                if (isbn != null && (books.existsByIsbn(isbn) || !seenIsbns.add(isbn))) {
                    skipped++;
                    errors.add("Row " + line + ": ISBN " + isbn + " is already in the catalogue, skipped.");
                    continue;
                }
                String tags = get(row, col, "tags");
                BookRequest req = new BookRequest(isbn, get(row, col, "title"), get(row, col, "subtitle"),
                        get(row, col, "authors"), get(row, col, "publisher"), integer(get(row, col, "publishedyear")),
                        get(row, col, "genre"), get(row, col, "language"), integer(get(row, col, "pages")),
                        get(row, col, "description"), get(row, col, "coverurl"),
                        tags == null ? null : Arrays.asList(tags.split(";")),
                        Optional.ofNullable(integer(get(row, col, "copies"))).orElse(1), null, get(row, col, "readurl"));
                Set<ConstraintViolation<BookRequest>> violations = validator.validate(req);
                if (!violations.isEmpty()) {
                    skipped++;
                    ConstraintViolation<BookRequest> v = violations.iterator().next();
                    errors.add("Row " + line + ": " + v.getPropertyPath() + " - " + v.getMessage());
                    continue;
                }
                bookService.create(req, null);
                imported++;
            } catch (NumberFormatException e) {
                skipped++;
                errors.add("Row " + line + ": a number column has text in it.");
            }
        }
        if (imported > 0) activity.record(actor, "IMPORT", "imported " + imported + " books from a CSV file");
        return new ImportResult(imported, skipped, errors.size() > 50 ? errors.subList(0, 50) : errors);
    }

    private static String get(List<String> row, Map<String, Integer> col, String name) {
        Integer i = col.get(name);
        if (i == null || i >= row.size()) return null;
        String v = row.get(i).trim();
        return v.isEmpty() ? null : v;
    }

    private static Integer integer(String s) {
        return s == null ? null : Integer.valueOf(s.trim());
    }

    private static String str(Integer i) {
        return i == null ? "" : i.toString();
    }

    static String quote(String s) {
        if (s == null) return "";
        // Guard against spreadsheet formula injection when the file is opened in Excel or Sheets.
        if (!s.isEmpty() && "=+-@".indexOf(s.charAt(0)) >= 0) s = "'" + s;
        if (s.contains(",") || s.contains("\"") || s.contains("\n") || s.contains("\r")) {
            return "\"" + s.replace("\"", "\"\"") + "\"";
        }
        return s;
    }

    /** Minimal RFC 4180 parser: quoted fields, doubled quotes and line breaks inside quotes. */
    static List<List<String>> parse(BufferedReader reader) throws IOException {
        List<List<String>> rows = new ArrayList<>();
        List<String> row = new ArrayList<>();
        StringBuilder field = new StringBuilder();
        boolean quoted = false;
        int ch;
        while ((ch = reader.read()) != -1) {
            char c = (char) ch;
            if (quoted) {
                if (c == '"') {
                    reader.mark(1);
                    int next = reader.read();
                    if (next == '"') field.append('"');
                    else {
                        quoted = false;
                        if (next != -1) reader.reset();
                    }
                } else field.append(c);
            } else if (c == '"') {
                quoted = true;
            } else if (c == ',') {
                row.add(field.toString());
                field.setLength(0);
            } else if (c == '\n' || c == '\r') {
                if (c == '\r') {
                    reader.mark(1);
                    if (reader.read() != '\n') reader.reset();
                }
                row.add(field.toString());
                field.setLength(0);
                rows.add(row);
                row = new ArrayList<>();
            } else field.append(c);
        }
        if (field.length() > 0 || !row.isEmpty()) {
            row.add(field.toString());
            rows.add(row);
        }
        return rows;
    }
}
