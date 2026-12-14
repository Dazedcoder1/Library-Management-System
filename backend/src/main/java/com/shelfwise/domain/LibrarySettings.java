package com.shelfwise.domain;

import jakarta.persistence.*;

import java.math.BigDecimal;

/** Library-wide lending policy. There is exactly one row, with id 1. */
@Entity
@Table(name = "library_settings")
public class LibrarySettings {
    public static final long SINGLETON_ID = 1L;

    @Id
    private Long id = SINGLETON_ID;
    @Column(name = "library_name", nullable = false)
    private String libraryName;
    @Column(nullable = false)
    private String currency;
    @Column(name = "loan_days", nullable = false)
    private int loanDays;
    @Column(name = "renewal_days", nullable = false)
    private int renewalDays;
    @Column(name = "max_renewals", nullable = false)
    private int maxRenewals;
    @Column(name = "max_active_loans", nullable = false)
    private int maxActiveLoans;
    @Column(name = "fine_per_day", nullable = false, precision = 10, scale = 2)
    private BigDecimal finePerDay;
    @Column(name = "max_fine_per_loan", nullable = false, precision = 10, scale = 2)
    private BigDecimal maxFinePerLoan;
    @Column(name = "lost_item_fee", nullable = false, precision = 10, scale = 2)
    private BigDecimal lostItemFee;
    @Column(name = "hold_pickup_days", nullable = false)
    private int holdPickupDays;
    @Column(name = "fine_block_threshold", nullable = false, precision = 10, scale = 2)
    private BigDecimal fineBlockThreshold;
    private String announcement;
    @Column(name = "allow_registration", nullable = false)
    private boolean allowRegistration = true;
    @Column(name = "reader_enabled", nullable = false)
    private boolean readerEnabled = true;

    public Long getId() { return id; }
    public String getLibraryName() { return libraryName; }
    public void setLibraryName(String libraryName) { this.libraryName = libraryName; }
    public String getCurrency() { return currency; }
    public void setCurrency(String currency) { this.currency = currency; }
    public int getLoanDays() { return loanDays; }
    public void setLoanDays(int loanDays) { this.loanDays = loanDays; }
    public int getRenewalDays() { return renewalDays; }
    public void setRenewalDays(int renewalDays) { this.renewalDays = renewalDays; }
    public int getMaxRenewals() { return maxRenewals; }
    public void setMaxRenewals(int maxRenewals) { this.maxRenewals = maxRenewals; }
    public int getMaxActiveLoans() { return maxActiveLoans; }
    public void setMaxActiveLoans(int maxActiveLoans) { this.maxActiveLoans = maxActiveLoans; }
    public BigDecimal getFinePerDay() { return finePerDay; }
    public void setFinePerDay(BigDecimal finePerDay) { this.finePerDay = finePerDay; }
    public BigDecimal getMaxFinePerLoan() { return maxFinePerLoan; }
    public void setMaxFinePerLoan(BigDecimal maxFinePerLoan) { this.maxFinePerLoan = maxFinePerLoan; }
    public BigDecimal getLostItemFee() { return lostItemFee; }
    public void setLostItemFee(BigDecimal lostItemFee) { this.lostItemFee = lostItemFee; }
    public int getHoldPickupDays() { return holdPickupDays; }
    public void setHoldPickupDays(int holdPickupDays) { this.holdPickupDays = holdPickupDays; }
    public BigDecimal getFineBlockThreshold() { return fineBlockThreshold; }
    public void setFineBlockThreshold(BigDecimal fineBlockThreshold) { this.fineBlockThreshold = fineBlockThreshold; }
    public String getAnnouncement() { return announcement; }
    public void setAnnouncement(String announcement) { this.announcement = announcement; }
    public boolean isAllowRegistration() { return allowRegistration; }
    public void setAllowRegistration(boolean allowRegistration) { this.allowRegistration = allowRegistration; }
    public boolean isReaderEnabled() { return readerEnabled; }
    public void setReaderEnabled(boolean readerEnabled) { this.readerEnabled = readerEnabled; }
}
