package com.shelfwise.service;

import com.shelfwise.domain.*;
import com.shelfwise.repository.*;
import com.shelfwise.web.ApiException;
import com.shelfwise.web.dto.Dtos.*;
import jakarta.persistence.criteria.Predicate;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

/**
 * Holds (reservations). A hold waits in a first-come queue per book; when a copy frees up it goes to the
 * hold shelf for the first person in line, who has a few days to collect it.
 */
@Service
public class HoldService {

    public static final List<HoldStatus> ACTIVE = List.of(HoldStatus.WAITING, HoldStatus.READY);

    private final HoldRepository holds;
    private final BookRepository books;
    private final CopyRepository copies;
    private final LoanRepository loans;
    private final UserRepository users;
    private final FineRepository fines;
    private final SettingsService settings;
    private final NotificationService notifications;
    private final ActivityService activity;
    private final DtoMapper mapper;
    private final Clock clock;

    public HoldService(HoldRepository holds, BookRepository books, CopyRepository copies, LoanRepository loans,
                       UserRepository users, FineRepository fines, SettingsService settings,
                       NotificationService notifications, ActivityService activity, DtoMapper mapper, Clock clock) {
        this.holds = holds;
        this.books = books;
        this.copies = copies;
        this.loans = loans;
        this.users = users;
        this.fines = fines;
        this.settings = settings;
        this.notifications = notifications;
        this.activity = activity;
        this.mapper = mapper;
        this.clock = clock;
    }

    @Transactional
    public HoldDto place(HoldRequest req, User actor) {
        User member = actor;
        if (req.memberId() != null && !req.memberId().equals(actor.getId())) {
            if (!actor.isStaff()) throw ApiException.forbidden("You can only place holds for yourself.");
            member = users.findById(req.memberId()).orElseThrow(() -> ApiException.notFound("Member"));
        }
        Book book = books.findById(req.bookId()).orElseThrow(() -> ApiException.notFound("Book"));
        CirculationService.checkCanBorrow(member, settings.current(), fines);
        if (holds.findFirstByBookIdAndMemberIdAndStatusIn(book.getId(), member.getId(), ACTIVE).isPresent()) {
            throw ApiException.conflict(self(member, actor) ? "You already have a hold on this book." : member.getFullName() + " already has a hold on this book.");
        }
        if (loans.existsByCopyBookIdAndMemberIdAndStatus(book.getId(), member.getId(), LoanStatus.ACTIVE)) {
            throw ApiException.conflict(self(member, actor) ? "You already have this book on loan." : member.getFullName() + " already has this book on loan.");
        }
        boolean hasActiveCopy = copies.findByBookIdOrderByIdAsc(book.getId()).stream()
                .anyMatch(c -> c.getStatus() != CopyStatus.LOST && c.getStatus() != CopyStatus.WITHDRAWN);
        if (!hasActiveCopy) throw ApiException.conflict("The library has no copies of this book to reserve.");

        Hold h = new Hold();
        h.setBook(book);
        h.setMember(member);
        h.setStatus(HoldStatus.WAITING);
        h.setPlacedAt(clock.instant());
        holds.save(h);

        // A copy on the shelf right now goes straight to the hold shelf for this member.
        Optional<Copy> free = queueAhead(h) > 0
                ? Optional.empty()
                : copies.findFirstByBookIdAndStatusOrderByIdAsc(book.getId(), CopyStatus.AVAILABLE);
        free.ifPresent(c -> makeReady(h, c));
        activity.record(actor, "HOLD_PLACED", self(member, actor)
                ? "placed a hold on " + book.getTitle()
                : "placed a hold on " + book.getTitle() + " for " + member.getFullName());
        return mapper.hold(h);
    }

    private long queueAhead(Hold h) {
        return holds.countByBookIdAndStatusAndPlacedAtBefore(h.getBook().getId(), HoldStatus.WAITING, h.getPlacedAt());
    }

    private static boolean self(User member, User actor) {
        return member.getId().equals(actor.getId());
    }

    @Transactional
    public void cancel(Long holdId, User actor) {
        Hold h = holds.findById(holdId).orElseThrow(() -> ApiException.notFound("Hold"));
        if (!actor.isStaff() && !h.getMember().getId().equals(actor.getId())) throw ApiException.notFound("Hold");
        if (!h.isActive()) throw ApiException.conflict("This hold is no longer active.");
        Copy copy = h.getCopy();
        h.setStatus(HoldStatus.CANCELLED);
        h.setCopy(null);
        if (copy != null) {
            copy.setStatus(CopyStatus.AVAILABLE);
            releaseCopy(copy);
        }
        activity.record(actor, "HOLD_CANCELLED", self(h.getMember(), actor)
                ? "cancelled a hold on " + h.getBook().getTitle()
                : "cancelled " + h.getMember().getFullName() + "'s hold on " + h.getBook().getTitle());
    }

    /**
     * Decides where a copy that just became free goes: to the first person waiting for the book, or back on
     * the shelf. Returns the hold that was made ready, if any.
     */
    @Transactional
    public Optional<Hold> releaseCopy(Copy copy) {
        if (copy.getStatus() != CopyStatus.AVAILABLE && copy.getStatus() != CopyStatus.ON_LOAN
                && copy.getStatus() != CopyStatus.ON_HOLD_SHELF) {
            return Optional.empty();
        }
        Optional<Hold> next = holds.findFirstByBookIdAndStatusOrderByPlacedAtAscIdAsc(copy.getBook().getId(), HoldStatus.WAITING);
        if (next.isPresent()) {
            makeReady(next.get(), copy);
        } else {
            copy.setStatus(CopyStatus.AVAILABLE);
        }
        return next;
    }

    private void makeReady(Hold h, Copy copy) {
        LibrarySettings s = settings.current();
        Instant now = clock.instant();
        copy.setStatus(CopyStatus.ON_HOLD_SHELF);
        h.setCopy(copy);
        h.setStatus(HoldStatus.READY);
        h.setReadyAt(now);
        h.setExpiresAt(now.plus(Duration.ofDays(s.getHoldPickupDays())));
        notifications.notify(h.getMember(), NotificationType.HOLD_READY, "Ready to collect: " + h.getBook().getTitle(),
                "Your hold is waiting at the desk for " + s.getHoldPickupDays() + " days.", "/books/" + h.getBook().getId());
    }

    /** Ready holds that nobody collected in time: expire them and pass the copy on. */
    @Transactional
    public int expireOverdueHolds() {
        Instant now = clock.instant();
        List<Hold> expired = holds.findByStatusAndExpiresAtBefore(HoldStatus.READY, now);
        for (Hold h : expired) {
            Copy copy = h.getCopy();
            h.setStatus(HoldStatus.EXPIRED);
            h.setCopy(null);
            notifications.notify(h.getMember(), NotificationType.HOLD_EXPIRED, "Hold expired: " + h.getBook().getTitle(),
                    "The pickup time ran out, so the copy went to the next person.", "/books/" + h.getBook().getId());
            activity.record(null, "HOLD_EXPIRED", "expired " + h.getMember().getFullName() + "'s hold on " + h.getBook().getTitle());
            if (copy != null) {
                copy.setStatus(CopyStatus.AVAILABLE);
                holds.flush();
                releaseCopy(copy);
            }
        }
        return expired.size();
    }

    @Transactional(readOnly = true)
    public PageDto<HoldDto> list(String status, Long memberId, int page, int size) {
        List<HoldStatus> statuses = switch (status == null ? "" : status.toUpperCase()) {
            case "WAITING" -> List.of(HoldStatus.WAITING);
            case "READY" -> List.of(HoldStatus.READY);
            case "ALL" -> List.of(HoldStatus.values());
            case "FULFILLED", "CANCELLED", "EXPIRED" -> List.of(HoldStatus.valueOf(status.toUpperCase()));
            default -> ACTIVE;
        };
        Specification<Hold> spec = (root, q, cb) -> {
            List<Predicate> p = new ArrayList<>();
            p.add(root.get("status").in(statuses));
            if (memberId != null) p.add(cb.equal(root.get("member").get("id"), memberId));
            return cb.and(p.toArray(Predicate[]::new));
        };
        var result = holds.findAll(spec, PageRequest.of(Math.max(page, 0), UserService.clamp(size),
                Sort.by(Sort.Order.asc("status"), Sort.Order.asc("placedAt"))));
        return PageDto.of(result, mapper::hold);
    }

    @Transactional(readOnly = true)
    public List<HoldDto> mine(User user) {
        return holds.findByMemberIdAndStatusInOrderByPlacedAtAsc(user.getId(), ACTIVE).stream().map(mapper::hold).toList();
    }
}
