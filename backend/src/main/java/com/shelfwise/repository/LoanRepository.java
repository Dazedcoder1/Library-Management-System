package com.shelfwise.repository;

import com.shelfwise.domain.Loan;
import com.shelfwise.domain.LoanStatus;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

public interface LoanRepository extends JpaRepository<Loan, Long>, JpaSpecificationExecutor<Loan> {
    Optional<Loan> findFirstByCopyIdAndStatus(Long copyId, LoanStatus status);
    long countByMemberIdAndStatus(Long memberId, LoanStatus status);
    long countByMemberIdAndStatusAndDueAtBefore(Long memberId, LoanStatus status, Instant time);
    long countByStatus(LoanStatus status);
    long countByStatusAndDueAtBefore(LoanStatus status, Instant time);
    long countByStatusAndDueAtBetween(LoanStatus status, Instant from, Instant to);
    boolean existsByCopyBookIdAndMemberIdAndStatus(Long bookId, Long memberId, LoanStatus status);
    boolean existsByMemberIdAndStatus(Long memberId, LoanStatus status);
    boolean existsByCopyBookIdAndStatus(Long bookId, LoanStatus status);
    Optional<Loan> findFirstByCopyBookIdAndMemberIdAndStatus(Long bookId, Long memberId, LoanStatus status);
    List<Loan> findByMemberIdAndStatusOrderByDueAtAsc(Long memberId, LoanStatus status);
    List<Loan> findByMemberIdAndStatusNotOrderByCheckedOutAtDesc(Long memberId, LoanStatus status);
    List<Loan> findByStatusAndDueAtBetweenAndDueSoonNotifiedFalse(LoanStatus status, Instant from, Instant to);
    List<Loan> findByStatusAndDueAtBeforeAndOverdueNotifiedFalse(LoanStatus status, Instant time);
    List<Loan> findByCheckedOutAtAfter(Instant time);
    List<Loan> findByReturnedAtAfter(Instant time);

    @Query("""
            select l.copy.book.id, count(l) from Loan l where l.checkedOutAt >= :since
            group by l.copy.book.id order by count(l) desc""")
    List<Object[]> popularSince(@Param("since") Instant since, Pageable pageable);
}
