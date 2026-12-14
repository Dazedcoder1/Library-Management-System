package com.shelfwise.domain;

import jakarta.persistence.*;
import java.time.Instant;

/** The full text of a free book, gzip-compressed. */
@Entity
@Table(name = "book_texts")
public class BookText {
    @Id
    @Column(name = "book_id")
    private Long bookId;
    @Column(nullable = false)
    private byte[] content;
    @Column(nullable = false)
    private int chars;
    @Column(name = "source_url", nullable = false)
    private String sourceUrl;
    @Column(name = "fetched_at", nullable = false)
    private Instant fetchedAt;

    public BookText() {}

    public BookText(Long bookId, byte[] content, int chars, String sourceUrl, Instant fetchedAt) {
        this.bookId = bookId;
        this.content = content;
        this.chars = chars;
        this.sourceUrl = sourceUrl;
        this.fetchedAt = fetchedAt;
    }

    public Long getBookId() { return bookId; }
    public byte[] getContent() { return content; }
    public int getChars() { return chars; }
    public String getSourceUrl() { return sourceUrl; }
    public Instant getFetchedAt() { return fetchedAt; }
}
