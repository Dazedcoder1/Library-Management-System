package com.shelfwise.repository;

import com.shelfwise.domain.ReadingProgress;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

public interface ReadingProgressRepository extends JpaRepository<ReadingProgress, Long> {
    Optional<ReadingProgress> findByUserIdAndBookId(Long userId, Long bookId);

    @Query("select p from ReadingProgress p join fetch p.book where p.user.id = :userId order by p.updatedAt desc")
    List<ReadingProgress> findForUser(Long userId);

    long countByUserIdAndFinishedAtIsNotNull(Long userId);

    long countByUserIdAndFinishedAtGreaterThanEqual(Long userId, Instant since);

    long countByUserIdAndFinishedAtIsNull(Long userId);

    long countByFinishedAtIsNotNull();

    @Query("select count(distinct p.user.id) from ReadingProgress p")
    long countReaders();

    @Query("select p.book.id, p.book.title, p.book.authors, p.book.coverUrl, count(p) from ReadingProgress p "
            + "group by p.book.id, p.book.title, p.book.authors, p.book.coverUrl order by count(p) desc")
    List<Object[]> mostRead(Pageable pageable);
}
