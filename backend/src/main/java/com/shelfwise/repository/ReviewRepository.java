package com.shelfwise.repository;

import com.shelfwise.domain.Review;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;

public interface ReviewRepository extends JpaRepository<Review, Long> {
    @Query(value = "select r from Review r join fetch r.book join fetch r.member "
            + "where (:q = '' or lower(r.book.title) like lower(concat('%', :q, '%')) "
            + "or lower(r.member.fullName) like lower(concat('%', :q, '%')) or lower(coalesce(r.comment, '')) like lower(concat('%', :q, '%'))) "
            + "and (:rating = 0 or r.rating = :rating)",
            countQuery = "select count(r) from Review r where (:q = '' or lower(r.book.title) like lower(concat('%', :q, '%')) "
            + "or lower(r.member.fullName) like lower(concat('%', :q, '%')) or lower(coalesce(r.comment, '')) like lower(concat('%', :q, '%'))) "
            + "and (:rating = 0 or r.rating = :rating)")
    Page<Review> search(@Param("q") String q, @Param("rating") int rating, Pageable pageable);

    List<Review> findByBookIdOrderByCreatedAtDesc(Long bookId);
    Optional<Review> findByBookIdAndMemberId(Long bookId, Long memberId);

    @Query("select coalesce(avg(r.rating), 0), count(r) from Review r where r.book.id = :bookId")
    List<Object[]> stats(@Param("bookId") Long bookId);
}
