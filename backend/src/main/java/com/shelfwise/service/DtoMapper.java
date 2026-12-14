package com.shelfwise.service;

import com.shelfwise.domain.*;
import com.shelfwise.repository.*;
import com.shelfwise.web.dto.Dtos.*;
import org.springframework.stereotype.Component;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.util.*;

/** Turns entities into API bodies, filling in the counts and derived fields each one needs. */
@Component
public class DtoMapper {

    private final LoanRepository loans;
    private final HoldRepository holds;
    private final FineRepository fines;
    private final CopyRepository copies;
    private final SettingsService settings;
    private final Clock clock;

    public DtoMapper(LoanRepository loans, HoldRepository holds, FineRepository fines, CopyRepository copies,
                     SettingsService settings, Clock clock) {
        this.loans = loans;
        this.holds = holds;
        this.fines = fines;
        this.copies = copies;
        this.settings = settings;
        this.clock = clock;
    }

    public UserDto user(User u) {
        Instant now = clock.instant();
        return new UserDto(u.getId(), u.getEmail(), u.getFullName(), u.getPhone(), u.getRole(), u.getCardNumber(),
                u.getStatus(), u.getCreatedAt(),
                loans.countByMemberIdAndStatus(u.getId(), LoanStatus.ACTIVE),
                loans.countByMemberIdAndStatusAndDueAtBefore(u.getId(), LoanStatus.ACTIVE, now),
                fines.unpaidTotal(u.getId()));
    }

    public LoanDto loan(Loan l) {
        return loan(l, settings.current());
    }

    public LoanDto loan(Loan l, LibrarySettings s) {
        Instant now = clock.instant();
        Copy c = l.getCopy();
        Book b = c.getBook();
        User m = l.getMember();
        boolean active = l.getStatus() == LoanStatus.ACTIVE;
        boolean overdue = l.isOverdueAt(now);
        Instant end = active ? now : l.getReturnedAt();
        long days = l.getStatus() == LoanStatus.LOST ? 0 : FinePolicy.daysOverdue(l.getDueAt(), end);
        BigDecimal accrued = active ? FinePolicy.overdueFine(s, l.getDueAt(), now) : BigDecimal.ZERO;
        boolean canRenew = active && !overdue && l.getRenewals() < s.getMaxRenewals()
                && !holds.existsByBookIdAndStatus(b.getId(), HoldStatus.WAITING);
        return new LoanDto(l.getId(), b.getId(), b.getTitle(), b.getAuthors(), b.getCoverUrl(), c.getId(),
                c.getBarcode(), m.getId(), m.getFullName(), m.getCardNumber(), l.getCheckedOutAt(), l.getDueAt(),
                l.getReturnedAt(), l.getRenewals(), s.getMaxRenewals(), l.getStatus(), overdue, days, accrued, canRenew);
    }

    public HoldDto hold(Hold h) {
        Book b = h.getBook();
        User m = h.getMember();
        long position = h.getStatus() == HoldStatus.WAITING
                ? holds.countByBookIdAndStatusAndPlacedAtBefore(b.getId(), HoldStatus.WAITING, h.getPlacedAt()) + 1
                : 0;
        return new HoldDto(h.getId(), b.getId(), b.getTitle(), b.getAuthors(), b.getCoverUrl(), m.getId(),
                m.getFullName(), m.getCardNumber(), h.getStatus(), h.getPlacedAt(), h.getReadyAt(), h.getExpiresAt(),
                position, h.getCopy() == null ? null : h.getCopy().getBarcode());
    }

    public FineDto fine(Fine f) {
        Loan l = f.getLoan();
        return new FineDto(f.getId(), f.getMember().getId(), f.getMember().getFullName(), l == null ? null : l.getId(),
                l == null ? null : l.getCopy().getBook().getTitle(), f.getAmount(), f.getReason(), f.getStatus(),
                f.getNote(), f.getCreatedAt(), f.getResolvedAt());
    }

    public ReviewDto review(Review r, User viewer) {
        boolean mine = viewer != null && viewer.getId().equals(r.getMember().getId());
        return new ReviewDto(r.getId(), r.getBook().getId(), r.getRating(), r.getComment(), r.getMember().getFullName(),
                r.getCreatedAt(), mine);
    }

    public CopyDto copy(Copy c) {
        Instant dueAt = c.getStatus() == CopyStatus.ON_LOAN
                ? loans.findFirstByCopyIdAndStatus(c.getId(), LoanStatus.ACTIVE).map(Loan::getDueAt).orElse(null)
                : null;
        return new CopyDto(c.getId(), c.getBarcode(), c.getStatus(), c.getShelfLocation(), c.getAcquiredAt(), dueAt);
    }

    /** Maps a page of books with one query for all their copy counts. */
    public List<BookSummary> bookSummaries(List<Book> books) {
        Map<Long, long[]> counts = copyCounts(books.stream().map(Book::getId).toList());
        return books.stream().map(b -> summary(b, counts.getOrDefault(b.getId(), new long[]{0, 0}))).toList();
    }

    public BookSummary bookSummary(Book b) {
        return bookSummaries(List.of(b)).getFirst();
    }

    private Map<Long, long[]> copyCounts(Collection<Long> ids) {
        Map<Long, long[]> out = new HashMap<>();
        if (ids.isEmpty()) return out;
        for (Object[] row : copies.countsForBooks(ids)) {
            out.put((Long) row[0], new long[]{((Number) row[1]).longValue(), row[2] == null ? 0 : ((Number) row[2]).longValue()});
        }
        return out;
    }

    private static BookSummary summary(Book b, long[] counts) {
        return new BookSummary(b.getId(), b.getIsbn(), b.getTitle(), b.getSubtitle(), b.getAuthors(), b.getGenre(),
                b.getLanguage(), b.getPublishedYear(), b.getCoverUrl(), counts[0], counts[1],
                Math.round(b.getRatingAvg() * 10) / 10.0, b.getRatingCount(), ReadingService.gutenbergId(b).isPresent());
    }
}
