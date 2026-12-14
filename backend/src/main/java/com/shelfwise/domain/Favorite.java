package com.shelfwise.domain;

import jakarta.persistence.*;
import java.io.Serializable;
import java.time.Instant;
import java.util.Objects;

/** A book a member saved to their shelf. */
@Entity
@Table(name = "favorites")
@IdClass(Favorite.Key.class)
public class Favorite {
    @Id
    @Column(name = "user_id")
    private Long userId;
    @Id
    @Column(name = "book_id")
    private Long bookId;
    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    public Favorite() {}

    public Favorite(Long userId, Long bookId, Instant createdAt) {
        this.userId = userId;
        this.bookId = bookId;
        this.createdAt = createdAt;
    }

    public Long getUserId() { return userId; }
    public Long getBookId() { return bookId; }
    public Instant getCreatedAt() { return createdAt; }

    public static class Key implements Serializable {
        private Long userId;
        private Long bookId;

        public Key() {}

        public Key(Long userId, Long bookId) {
            this.userId = userId;
            this.bookId = bookId;
        }

        @Override
        public boolean equals(Object o) {
            return o instanceof Key k && Objects.equals(userId, k.userId) && Objects.equals(bookId, k.bookId);
        }

        @Override
        public int hashCode() {
            return Objects.hash(userId, bookId);
        }
    }
}
