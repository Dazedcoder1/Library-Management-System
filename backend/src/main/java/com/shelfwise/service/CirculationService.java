package com.shelfwise.service;

import com.shelfwise.domain.*;
import com.shelfwise.repository.*;
import com.shelfwise.web.ApiException;
import com.shelfwise.web.dto.Dtos.*;
import jakarta.persistence.criteria.*;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Optional;

/** Checkouts, renewals, returns and lost items. */
@Service
public class CirculationService {

    private final LoanRepository loans;
    private final CopyRepository copies;
    private final UserRepository users;
    private final HoldRepository holds;
    private final FineRepository fines;
    private final HoldService holdService;
    private final SettingsService settings;
    private final NotificationService notifications;
    private final ActivityService activity;
    private final DtoMapper mapper;
    private final Clock clock;

    public CirculationService(LoanRepository loans, CopyRepository copies, UserRepository users, HoldRepository holds,
                              FineRepository fines, HoldService holdService, SettingsService settings,
                              NotificationService notifications, ActivityService activity, DtoMapper mapper, Clock clock) {
        this.loans = loans;
        this.copies = copies;
        this.users = users;
        this.holds = holds;
        this.fines = fines;
        this.holdService = holdService;
        this.settings = settings;
        this.notifications = notifications;
        this.activity = activity;
        this.mapper = mapper;
        this.clock = clock;
    }

    /** Throws when the member may not borrow, renew or reserve right now. */
    static void checkCanBorrow(User member, LibrarySettings s, FineRepository fines) {
        if (member.getStatus() != UserStatus.ACTIVE) {
            throw ApiException.conflict(member.getFullName() + "'s account is suspended.");
        }
        BigDecimal unpaid = fines.unpaidTotal(member.getId());
        if (s.getFineBlockThreshold().signum() > 0 && unpaid.compareTo(s.getFineBlockThreshold()) >= 0) {
            throw ApiException.conflict(member.getFullName() + " has " + unpaid.setScale(2) + " " + s.getCurrency()
                    + " in unpaid fines. Fines need to be paid before borrowing.");
        }
    }

    // ---- checkout ----

    @Transactional
    public LoanDto checkout(CheckoutRequest req, User staff) {
        User member;
        if (req.memberId() != null) {
            member = users.findById(req.memberId()).orElseThrow(() -> ApiException.notFound("Member"));
        } else if (req.cardNumber() != null && !req.cardNumber().isBlank()) {
            member = users.findByCardNumberIgnoreCase(req.cardNumber().trim())
                    .orElseThrow(() -> new ApiException(org.springframework.http.HttpStatus.NOT_FOUND, "No member has this card number."));
        } else {
            throw ApiException.badRequest("Choose a member or scan their library card.");
        }
        Copy copy = copies.findByBarcodeIgnoreCase(req.barcode().trim())
                .orElseThrow(() -> new ApiException(org.springframework.http.HttpStatus.NOT_FOUND, "No copy has this barcode."));
        return mapper.loan(lend(member, copy, staff));
    }

    @Transactional
    public LoanDto checkoutHold(Long holdId, User staff) {
        Hold h = holds.findById(holdId).orElseThrow(() -> ApiException.notFound("Hold"));
        if (h.getStatus() != HoldStatus.READY || h.getCopy() == null) {
            throw ApiException.conflict("This hold isn't ready for pickup yet.");
        }
        return mapper.loan(lend(h.getMember(), h.getCopy(), staff));
    }

    private Loan lend(User member, Copy copy, User staff) {
        LibrarySettings s = settings.current();
        checkCanBorrow(member, s, fines);
        long active = loans.countByMemberIdAndStatus(member.getId(), LoanStatus.ACTIVE);
        if (active >= s.getMaxActiveLoans()) {
            throw ApiException.conflict(member.getFullName() + " already has " + active + " books out, the most allowed.");
        }
        Book book = copy.getBook();
        Optional<Hold> memberHold = holds.findFirstByBookIdAndMemberIdAndStatusIn(book.getId(), member.getId(), HoldService.ACTIVE);
        switch (copy.getStatus()) {
            case AVAILABLE -> { }
            case ON_HOLD_SHELF -> {
                Hold reserved = holds.findFirstByCopyIdAndStatus(copy.getId(), HoldStatus.READY).orElse(null);
                if (reserved != null && !reserved.getMember().getId().equals(member.getId())) {
                    throw ApiException.conflict("This copy is on the hold shelf for " + reserved.getMember().getFullName() + ".");
                }
            }
            case ON_LOAN -> throw ApiException.conflict("This copy is already on loan. Return it first.");
            default -> throw ApiException.conflict("This copy is marked " + copy.getStatus().name().toLowerCase(Locale.ROOT)
                    .replace('_', ' ') + " and can't be lent.");
        }
        // Fulfil the member's own hold on this book; if they took a different copy than the reserved one,
        // the reserved copy goes on to the next person in line.
        memberHold.ifPresent(h -> {
            Copy reservedCopy = h.getCopy();
            h.setStatus(HoldStatus.FULFILLED);
            h.setCopy(null);
            if (reservedCopy != null && !reservedCopy.getId().equals(copy.getId())) {
                reservedCopy.setStatus(CopyStatus.AVAILABLE);
                holds.flush();
                holdService.releaseCopy(reservedCopy);
            }
        });

        Instant now = clock.instant();
        Loan loan = new Loan();
        loan.setCopy(copy);
        loan.setMember(member);
        loan.setCheckedOutAt(now);
        loan.setDueAt(now.plus(Duration.ofDays(s.getLoanDays())));
        loan.setStatus(LoanStatus.ACTIVE);
        copy.setStatus(CopyStatus.ON_LOAN);
        book.setLoanCount(book.getLoanCount() + 1);
        loans.save(loan);
        activity.record(staff, "CHECKOUT", "checked out " + book.getTitle() + " to " + member.getFullName());
        return loan;
    }

    // ---- renew ----

    @Transactional
    public LoanDto renew(Long loanId, User actor) {
        Loan loan = loans.findById(loanId).orElseThrow(() -> ApiException.notFound("Loan"));
        boolean own = loan.getMember().getId().equals(actor.getId());
        if (!actor.isStaff() && !own) throw ApiException.notFound("Loan");
        LibrarySettings s = settings.current();
        Instant now = clock.instant();
        if (loan.getStatus() != LoanStatus.ACTIVE) throw ApiException.conflict("This loan has already ended.");
        if (loan.isOverdueAt(now)) throw ApiException.conflict("Overdue books can't be renewed. Please return it.");
        if (loan.getRenewals() >= s.getMaxRenewals()) {
            throw ApiException.conflict("This book has been renewed the most times allowed (" + s.getMaxRenewals() + ").");
        }
        if (holds.existsByBookIdAndStatus(loan.getCopy().getBook().getId(), HoldStatus.WAITING)) {
            throw ApiException.conflict("Someone is waiting for this book, so it can't be renewed.");
        }
        checkCanBorrow(loan.getMember(), s, fines);
        loan.setDueAt(loan.getDueAt().plus(Duration.ofDays(s.getRenewalDays())));
        loan.setRenewals(loan.getRenewals() + 1);
        loan.setDueSoonNotified(false);
        activity.record(actor, "RENEW", own
                ? "renewed " + loan.getCopy().getBook().getTitle()
                : "renewed " + loan.getCopy().getBook().getTitle() + " for " + loan.getMember().getFullName());
        return mapper.loan(loan, s);
    }

    // ---- return ----

    @Transactional
    public ReturnResult returnLoan(Long loanId, User staff) {
        Loan loan = loans.findById(loanId).orElseThrow(() -> ApiException.notFound("Loan"));
        return doReturn(loan, staff);
    }

    @Transactional
    public ReturnResult returnByBarcode(String barcode, User staff) {
        Copy copy = copies.findByBarcodeIgnoreCase(barcode.trim())
                .orElseThrow(() -> new ApiException(org.springframework.http.HttpStatus.NOT_FOUND, "No copy has this barcode."));
        Loan loan = loans.findFirstByCopyIdAndStatus(copy.getId(), LoanStatus.ACTIVE)
                .orElseThrow(() -> ApiException.conflict("This copy isn't on loan."));
        return doReturn(loan, staff);
    }

    private ReturnResult doReturn(Loan loan, User staff) {
        if (loan.getStatus() != LoanStatus.ACTIVE) throw ApiException.conflict("This loan has already ended.");
        LibrarySettings s = settings.current();
        Instant now = clock.instant();
        Book book = loan.getCopy().getBook();
        loan.setReturnedAt(now);
        loan.setStatus(LoanStatus.RETURNED);

        Fine fine = null;
        BigDecimal amount = FinePolicy.overdueFine(s, loan.getDueAt(), now);
        if (amount.signum() > 0) {
            long days = FinePolicy.daysOverdue(loan.getDueAt(), now);
            fine = newFine(loan.getMember(), loan, amount, FineReason.OVERDUE,
                    days + (days == 1 ? " day" : " days") + " late");
            notifications.notify(loan.getMember(), NotificationType.FINE, "Late fee for " + book.getTitle(),
                    "A fine of " + amount + " " + s.getCurrency() + " was added because the book came back "
                            + days + (days == 1 ? " day" : " days") + " late.", "/account");
        }

        loans.flush();
        Optional<Hold> ready = holdService.releaseCopy(loan.getCopy());
        activity.record(staff, "RETURN", "checked in " + book.getTitle() + " from " + loan.getMember().getFullName());
        return new ReturnResult(mapper.loan(loan, s), fine == null ? null : mapper.fine(fine),
                ready.map(h -> new HoldReady(h.getId(), h.getMember().getFullName())).orElse(null));
    }

    @Transactional
    public LoanDto markLost(Long loanId, User staff) {
        Loan loan = loans.findById(loanId).orElseThrow(() -> ApiException.notFound("Loan"));
        if (loan.getStatus() != LoanStatus.ACTIVE) throw ApiException.conflict("This loan has already ended.");
        LibrarySettings s = settings.current();
        loan.setStatus(LoanStatus.LOST);
        loan.setReturnedAt(clock.instant());
        loan.getCopy().setStatus(CopyStatus.LOST);
        Book book = loan.getCopy().getBook();
        if (s.getLostItemFee().signum() > 0) {
            newFine(loan.getMember(), loan, s.getLostItemFee(), FineReason.LOST, "Lost copy " + loan.getCopy().getBarcode());
            notifications.notify(loan.getMember(), NotificationType.FINE, "Lost item fee for " + book.getTitle(),
                    "A replacement fee of " + s.getLostItemFee() + " " + s.getCurrency() + " was added.", "/account");
        }
        activity.record(staff, "LOST", "marked " + book.getTitle() + " lost by " + loan.getMember().getFullName());
        return mapper.loan(loan, s);
    }

    private Fine newFine(User member, Loan loan, BigDecimal amount, FineReason reason, String note) {
        Fine f = new Fine();
        f.setMember(member);
        f.setLoan(loan);
        f.setAmount(amount);
        f.setReason(reason);
        f.setStatus(FineStatus.UNPAID);
        f.setNote(note);
        f.setCreatedAt(clock.instant());
        return fines.save(f);
    }

    // ---- lists ----

    @Transactional(readOnly = true)
    public PageDto<LoanDto> list(String status, Long memberId, String q, int page, int size) {
        String st = status == null ? "ACTIVE" : status.toUpperCase(Locale.ROOT);
        Instant now = clock.instant();
        Specification<Loan> spec = (root, cq, cb) -> {
            List<Predicate> p = new ArrayList<>();
            switch (st) {
                case "ALL" -> { }
                case "OVERDUE" -> {
                    p.add(cb.equal(root.get("status"), LoanStatus.ACTIVE));
                    p.add(cb.lessThan(root.get("dueAt"), now));
                }
                case "RETURNED" -> p.add(cb.equal(root.get("status"), LoanStatus.RETURNED));
                case "LOST" -> p.add(cb.equal(root.get("status"), LoanStatus.LOST));
                default -> p.add(cb.equal(root.get("status"), LoanStatus.ACTIVE));
            }
            if (memberId != null) p.add(cb.equal(root.get("member").get("id"), memberId));
            if (q != null && !q.isBlank()) {
                String like = "%" + q.trim().toLowerCase(Locale.ROOT) + "%";
                Join<Loan, Copy> copy = root.join("copy");
                Join<Copy, Book> book = copy.join("book");
                Join<Loan, User> member = root.join("member");
                p.add(cb.or(cb.like(cb.lower(book.get("title")), like), cb.like(cb.lower(member.get("fullName")), like),
                        cb.like(cb.lower(copy.get("barcode")), like), cb.like(cb.lower(member.get("cardNumber")), like)));
            }
            return cb.and(p.toArray(Predicate[]::new));
        };
        Sort sort = st.equals("ACTIVE") || st.equals("OVERDUE")
                ? Sort.by(Sort.Order.asc("dueAt"), Sort.Order.asc("id"))
                : Sort.by(Sort.Order.desc("checkedOutAt"), Sort.Order.desc("id"));
        LibrarySettings s = settings.current();
        var result = loans.findAll(spec, PageRequest.of(Math.max(page, 0), UserService.clamp(size), sort));
        return PageDto.of(result, l -> mapper.loan(l, s));
    }

    @Transactional(readOnly = true)
    public List<LoanDto> mine(User user, String status) {
        LibrarySettings s = settings.current();
        List<Loan> list = "HISTORY".equalsIgnoreCase(status)
                ? loans.findByMemberIdAndStatusNotOrderByCheckedOutAtDesc(user.getId(), LoanStatus.ACTIVE)
                : loans.findByMemberIdAndStatusOrderByDueAtAsc(user.getId(), LoanStatus.ACTIVE);
        return list.stream().map(l -> mapper.loan(l, s)).toList();
    }

    @Transactional(readOnly = true)
    public MeSummary summary(User user) {
        Instant now = clock.instant();
        return new MeSummary(
                loans.countByMemberIdAndStatus(user.getId(), LoanStatus.ACTIVE),
                loans.countByMemberIdAndStatusAndDueAtBefore(user.getId(), LoanStatus.ACTIVE, now),
                holds.countByMemberIdAndStatus(user.getId(), HoldStatus.READY),
                holds.countByMemberIdAndStatus(user.getId(), HoldStatus.WAITING),
                fines.unpaidTotal(user.getId()),
                loans.findByMemberIdAndStatusOrderByDueAtAsc(user.getId(), LoanStatus.ACTIVE).stream()
                        .filter(l -> !l.getDueAt().isBefore(now) && l.getDueAt().isBefore(now.plus(Duration.ofDays(3))))
                        .count());
    }

    // ---- reminders (run by the scheduler) ----

    @Transactional
    public int sendReminders() {
        Instant now = clock.instant();
        int sent = 0;
        for (Loan l : loans.findByStatusAndDueAtBetweenAndDueSoonNotifiedFalse(LoanStatus.ACTIVE, now, now.plus(Duration.ofDays(2)))) {
            notifications.notify(l.getMember(), NotificationType.DUE_SOON, "Due soon: " + l.getCopy().getBook().getTitle(),
                    "Please return or renew it in the next two days.", "/account");
            l.setDueSoonNotified(true);
            sent++;
        }
        for (Loan l : loans.findByStatusAndDueAtBeforeAndOverdueNotifiedFalse(LoanStatus.ACTIVE, now)) {
            notifications.notify(l.getMember(), NotificationType.OVERDUE, "Overdue: " + l.getCopy().getBook().getTitle(),
                    "This book is past its due date. A daily late fee applies until it's returned.", "/account");
            l.setOverdueNotified(true);
            sent++;
        }
        return sent;
    }
}
