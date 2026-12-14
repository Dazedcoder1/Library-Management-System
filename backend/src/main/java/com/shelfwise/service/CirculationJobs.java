package com.shelfwise.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** Background housekeeping: reminders for due and overdue books, and expiry of uncollected holds. */
@Component
@ConditionalOnProperty(name = "app.jobs-enabled", havingValue = "true", matchIfMissing = true)
public class CirculationJobs {

    private static final Logger log = LoggerFactory.getLogger(CirculationJobs.class);

    private final CirculationService circulation;
    private final HoldService holds;

    public CirculationJobs(CirculationService circulation, HoldService holds) {
        this.circulation = circulation;
        this.holds = holds;
    }

    @Scheduled(initialDelayString = "PT1M", fixedDelayString = "PT15M")
    public void run() {
        int expired = holds.expireOverdueHolds();
        int reminders = circulation.sendReminders();
        if (expired > 0 || reminders > 0) {
            log.info("Housekeeping: {} holds expired, {} reminders sent", expired, reminders);
        }
    }
}
