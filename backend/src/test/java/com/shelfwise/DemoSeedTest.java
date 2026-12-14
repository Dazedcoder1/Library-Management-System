package com.shelfwise;

import com.shelfwise.config.GutenbergCatalogue;
import com.shelfwise.repository.BookRepository;
import com.shelfwise.repository.LoanRepository;
import com.shelfwise.service.DashboardService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;

import static org.assertj.core.api.Assertions.assertThat;

/** Boots the app with demo data on, as a fresh local install does, and checks the data is usable. */
@SpringBootTest(properties = "app.seed-demo=true")
@ActiveProfiles("test")
class DemoSeedTest {

    @Autowired BookRepository books;
    @Autowired LoanRepository loans;
    @Autowired DashboardService dashboard;

    @Test
    void demoLibraryIsSeeded() {
        assertThat(books.count()).isGreaterThan(30 + GutenbergCatalogue.load().size());
        assertThat(loans.count()).isGreaterThan(70);
        var d = dashboard.build();
        assertThat(d.totals().overdueLoans()).isEqualTo(2);
        assertThat(d.totals().holdsReady()).isEqualTo(1);
        assertThat(d.popularBooks()).isNotEmpty();
    }
}
