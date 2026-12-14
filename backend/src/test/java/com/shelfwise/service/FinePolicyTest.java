package com.shelfwise.service;

import com.shelfwise.domain.LibrarySettings;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.time.Duration;
import java.time.Instant;

import static org.assertj.core.api.Assertions.assertThat;

class FinePolicyTest {

    private static final Instant DUE = Instant.parse("2026-01-10T12:00:00Z");

    private static LibrarySettings settings(String perDay, String cap) {
        LibrarySettings s = new LibrarySettings();
        s.setFinePerDay(new BigDecimal(perDay));
        s.setMaxFinePerLoan(new BigDecimal(cap));
        return s;
    }

    @Test
    void noFineOnOrBeforeTheDueTime() {
        assertThat(FinePolicy.daysOverdue(DUE, DUE)).isZero();
        assertThat(FinePolicy.daysOverdue(DUE, DUE.minusSeconds(60))).isZero();
        assertThat(FinePolicy.overdueFine(settings("5", "200"), DUE, DUE)).isEqualByComparingTo("0");
    }

    @Test
    void everyStartedDayCounts() {
        assertThat(FinePolicy.daysOverdue(DUE, DUE.plus(Duration.ofMinutes(1)))).isEqualTo(1);
        assertThat(FinePolicy.daysOverdue(DUE, DUE.plus(Duration.ofDays(1)))).isEqualTo(1);
        assertThat(FinePolicy.daysOverdue(DUE, DUE.plus(Duration.ofDays(1)).plusSeconds(60))).isEqualTo(2);
        assertThat(FinePolicy.overdueFine(settings("2.50", "200"), DUE, DUE.plus(Duration.ofDays(3)))).isEqualByComparingTo("7.50");
    }

    @Test
    void capApplies() {
        assertThat(FinePolicy.overdueFine(settings("5", "20"), DUE, DUE.plus(Duration.ofDays(30)))).isEqualByComparingTo("20.00");
        // A cap of zero means no cap.
        assertThat(FinePolicy.overdueFine(settings("5", "0"), DUE, DUE.plus(Duration.ofDays(30)))).isEqualByComparingTo("150.00");
    }
}
