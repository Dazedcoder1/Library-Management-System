package com.shelfwise.repository;

import com.shelfwise.domain.Hold;
import com.shelfwise.domain.HoldStatus;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface HoldRepository extends JpaRepository<Hold, Long>, JpaSpecificationExecutor<Hold> {
    Optional<Hold> findFirstByBookIdAndStatusOrderByPlacedAtAscIdAsc(Long bookId, HoldStatus status);
    Optional<Hold> findFirstByCopyIdAndStatus(Long copyId, HoldStatus status);
    Optional<Hold> findFirstByBookIdAndMemberIdAndStatusIn(Long bookId, Long memberId, Collection<HoldStatus> statuses);
    boolean existsByBookIdAndStatus(Long bookId, HoldStatus status);
    long countByBookIdAndStatus(Long bookId, HoldStatus status);
    long countByStatus(HoldStatus status);
    long countByMemberIdAndStatus(Long memberId, HoldStatus status);
    List<Hold> findByMemberIdAndStatusInOrderByPlacedAtAsc(Long memberId, Collection<HoldStatus> statuses);
    List<Hold> findByStatusAndExpiresAtBefore(HoldStatus status, Instant time);
    List<Hold> findByBookIdAndStatusIn(Long bookId, Collection<HoldStatus> statuses);

    /** Waiting holds on the same book placed before this one: the queue ahead of it. */
    long countByBookIdAndStatusAndPlacedAtBefore(Long bookId, HoldStatus status, Instant placedAt);
}
