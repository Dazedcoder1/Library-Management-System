package com.shelfwise.repository;

import com.shelfwise.domain.Fine;
import com.shelfwise.domain.FineStatus;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.math.BigDecimal;
import java.util.List;

public interface FineRepository extends JpaRepository<Fine, Long>, JpaSpecificationExecutor<Fine> {
    @Query("select coalesce(sum(f.amount), 0) from Fine f where f.member.id = :memberId and f.status = com.shelfwise.domain.FineStatus.UNPAID")
    BigDecimal unpaidTotal(@Param("memberId") Long memberId);

    @Query("select coalesce(sum(f.amount), 0) from Fine f where f.status = com.shelfwise.domain.FineStatus.UNPAID")
    BigDecimal unpaidTotalAll();

    boolean existsByMemberIdAndStatus(Long memberId, FineStatus status);
    List<Fine> findByMemberIdOrderByCreatedAtDesc(Long memberId);
}
