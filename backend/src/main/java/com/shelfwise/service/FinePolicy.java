package com.shelfwise.service;

import com.shelfwise.domain.LibrarySettings;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Duration;
import java.time.Instant;

/** Overdue rules: every started day past the due time costs the daily rate, up to the per-loan cap. */
public final class FinePolicy {
    private FinePolicy() {}

    public static long daysOverdue(Instant dueAt, Instant at) {
        if (at == null || !at.isAfter(dueAt)) return 0;
        long minutes = Duration.between(dueAt, at).toMinutes();
        return Math.max(1, (minutes + 1439) / 1440);
    }

    public static BigDecimal overdueFine(LibrarySettings settings, Instant dueAt, Instant at) {
        long days = daysOverdue(dueAt, at);
        if (days == 0) return BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);
        BigDecimal amount = settings.getFinePerDay().multiply(BigDecimal.valueOf(days));
        if (settings.getMaxFinePerLoan().signum() > 0 && amount.compareTo(settings.getMaxFinePerLoan()) > 0) {
            amount = settings.getMaxFinePerLoan();
        }
        return amount.setScale(2, RoundingMode.HALF_UP);
    }
}
