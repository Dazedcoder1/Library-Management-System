package com.shelfwise.repository;

import com.shelfwise.domain.Copy;
import com.shelfwise.domain.CopyStatus;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface CopyRepository extends JpaRepository<Copy, Long> {
    List<Copy> findByBookIdOrderByIdAsc(Long bookId);
    Optional<Copy> findByBarcodeIgnoreCase(String barcode);
    boolean existsByBarcode(String barcode);
    Optional<Copy> findFirstByBookIdAndStatusOrderByIdAsc(Long bookId, CopyStatus status);
    boolean existsByBookIdAndStatus(Long bookId, CopyStatus status);
    long countByStatusNotIn(Collection<CopyStatus> statuses);
    long countByStatus(CopyStatus status);

    /** Rows of [bookId, total usable copies, available copies]. Lost and withdrawn copies don't count. */
    @Query("""
            select c.book.id, count(c), sum(case when c.status = com.shelfwise.domain.CopyStatus.AVAILABLE then 1 else 0 end)
            from Copy c where c.book.id in :bookIds
              and c.status not in (com.shelfwise.domain.CopyStatus.LOST, com.shelfwise.domain.CopyStatus.WITHDRAWN)
            group by c.book.id""")
    List<Object[]> countsForBooks(@Param("bookIds") Collection<Long> bookIds);
}
