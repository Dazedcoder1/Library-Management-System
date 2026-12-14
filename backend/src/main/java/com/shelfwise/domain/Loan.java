package com.shelfwise.domain;

import jakarta.persistence.*;

import java.time.Instant;

@Entity
@Table(name = "loans")
public class Loan {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "copy_id")
    private Copy copy;
    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "member_id")
    private User member;
    @Column(name = "checked_out_at", nullable = false)
    private Instant checkedOutAt;
    @Column(name = "due_at", nullable = false)
    private Instant dueAt;
    @Column(name = "returned_at")
    private Instant returnedAt;
    @Column(nullable = false)
    private int renewals;
    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private LoanStatus status = LoanStatus.ACTIVE;
    @Column(name = "due_soon_notified", nullable = false)
    private boolean dueSoonNotified;
    @Column(name = "overdue_notified", nullable = false)
    private boolean overdueNotified;

    public boolean isOverdueAt(Instant now) { return status == LoanStatus.ACTIVE && now.isAfter(dueAt); }

    public Long getId() { return id; }
    public Copy getCopy() { return copy; }
    public void setCopy(Copy copy) { this.copy = copy; }
    public User getMember() { return member; }
    public void setMember(User member) { this.member = member; }
    public Instant getCheckedOutAt() { return checkedOutAt; }
    public void setCheckedOutAt(Instant checkedOutAt) { this.checkedOutAt = checkedOutAt; }
    public Instant getDueAt() { return dueAt; }
    public void setDueAt(Instant dueAt) { this.dueAt = dueAt; }
    public Instant getReturnedAt() { return returnedAt; }
    public void setReturnedAt(Instant returnedAt) { this.returnedAt = returnedAt; }
    public int getRenewals() { return renewals; }
    public void setRenewals(int renewals) { this.renewals = renewals; }
    public LoanStatus getStatus() { return status; }
    public void setStatus(LoanStatus status) { this.status = status; }
    public boolean isDueSoonNotified() { return dueSoonNotified; }
    public void setDueSoonNotified(boolean dueSoonNotified) { this.dueSoonNotified = dueSoonNotified; }
    public boolean isOverdueNotified() { return overdueNotified; }
    public void setOverdueNotified(boolean overdueNotified) { this.overdueNotified = overdueNotified; }
}
