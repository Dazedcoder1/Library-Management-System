package com.shelfwise.repository;

import com.shelfwise.domain.Review;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;

public interface ReviewRepository extends JpaRepository<Review, Long> {
    List<Review> findByBookIdOrderByCreatedAtDesc(Long bookId);
    Optional<Review> findByBookIdAndMemberId(Long bookId, Long memberId);

    @Query("select coalesce(avg(r.rating), 0), count(r) from Review r where r.book.id = :bookId")
    List<Object[]> stats(@Param("bookId") Long bookId);
}
