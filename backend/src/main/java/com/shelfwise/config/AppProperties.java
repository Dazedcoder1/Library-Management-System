package com.shelfwise.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

import java.time.ZoneId;
import java.util.List;

@ConfigurationProperties(prefix = "app")
public record AppProperties(
        String jwtSecret,
        int jwtTtlHours,
        String timeZone,
        boolean seedDemo,
        boolean seedFreeBooks,
        String adminEmail,
        String adminPassword,
        List<String> corsOrigins) {

    public ZoneId zone() {
        return ZoneId.of(timeZone == null || timeZone.isBlank() ? "UTC" : timeZone);
    }
}
