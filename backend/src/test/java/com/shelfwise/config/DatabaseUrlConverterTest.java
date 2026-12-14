package com.shelfwise.config;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class DatabaseUrlConverterTest {

    @Test
    void neonConnectionStringBecomesJdbcSettings() {
        var props = DatabaseUrlConverter.convert(
                "postgresql://neondb_owner:p%40ss:word@ep-cool-bird-a1b2c3.ap-southeast-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require");
        assertThat(props).containsEntry("spring.datasource.url",
                "jdbc:postgresql://ep-cool-bird-a1b2c3.ap-southeast-1.aws.neon.tech/neondb?sslmode=require");
        assertThat(props).containsEntry("spring.datasource.username", "neondb_owner");
        assertThat(props).containsEntry("spring.datasource.password", "p@ss:word");
    }

    @Test
    void addsSslForRemoteHostsAndKeepsThePort() {
        var props = DatabaseUrlConverter.convert("postgres://u:pw@db.example.com:6543/library");
        assertThat(props).containsEntry("spring.datasource.url",
                "jdbc:postgresql://db.example.com:6543/library?sslmode=require");
    }

    @Test
    void leavesJdbcAddressesAndBlanksAlone() {
        assertThat(DatabaseUrlConverter.convert("jdbc:postgresql://localhost:5432/shelfwise")).isEmpty();
        assertThat(DatabaseUrlConverter.convert(null)).isEmpty();
        assertThat(DatabaseUrlConverter.convert("postgresql://u:p@localhost/shelfwise"))
                .containsEntry("spring.datasource.url", "jdbc:postgresql://localhost/shelfwise");
    }
}
