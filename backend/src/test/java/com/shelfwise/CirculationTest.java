package com.shelfwise;

import com.fasterxml.jackson.databind.JsonNode;
import com.shelfwise.service.CirculationService;
import com.shelfwise.service.HoldService;
import com.shelfwise.support.ApiTest;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

import java.time.Duration;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

class CirculationTest extends ApiTest {

    @Autowired CirculationService circulation;
    @Autowired HoldService holdService;

    private String barcode(JsonNode book, int i) {
        return book.get("copies").get(i).get("barcode").asText();
    }

    @Test
    void checkoutRenewAndReturnOnTime() throws Exception {
        JsonNode book = newBook("Dune", "Frank Herbert", "Science Fiction", 1);
        String[] m = newMember("Riya");

        JsonNode loan = post("/loans/checkout", admin, Map.of("cardNumber", m[2], "barcode", barcode(book, 0)))
                .expect(201).body();
        assertThat(loan.get("dueAt").asText()).isEqualTo("2026-03-16T09:00:00Z");
        assertThat(loan.get("canRenew").asBoolean()).isTrue();

        // The member renews it themselves.
        JsonNode renewed = post("/loans/" + loan.get("id") + "/renew", m[0], null).expect(200).body();
        assertThat(renewed.get("dueAt").asText()).isEqualTo("2026-03-30T09:00:00Z");
        assertThat(renewed.get("renewals").asInt()).isEqualTo(1);

        // Someone else can't renew it.
        String[] other = newMember("Other");
        post("/loans/" + loan.get("id") + "/renew", other[0], null).expect(404);

        JsonNode result = post("/loans/return", admin, Map.of("barcode", barcode(book, 0))).expect(200).body();
        assertThat(result.get("fine").isNull()).isTrue();
        assertThat(result.get("loan").get("status").asText()).isEqualTo("RETURNED");
        assertThat(get("/books/" + book.get("id"), null).body().get("availableCopies").asInt()).isEqualTo(1);
    }

    @Test
    void lateReturnChargesAFineAndPassesTheCopyToTheHoldQueue() throws Exception {
        JsonNode book = newBook("Project Hail Mary", "Andy Weir", "Science Fiction", 1);
        String[] a = newMember("Aarav");
        String[] b = newMember("Diya");

        JsonNode loan = post("/loans/checkout", admin, Map.of("memberId", Long.valueOf(a[1]), "barcode", barcode(book, 0)))
                .expect(201).body();

        JsonNode hold = post("/holds", b[0], Map.of("bookId", book.get("id").asLong())).expect(201).body();
        assertThat(hold.get("status").asText()).isEqualTo("WAITING");
        assertThat(hold.get("position").asInt()).isEqualTo(1);

        // Can't renew while someone waits.
        assertThat(post("/loans/" + loan.get("id") + "/renew", a[0], null).expect(409).body().get("message").asText())
                .contains("waiting");

        clock.advance(Duration.ofDays(17));
        JsonNode overdue = get("/loans?status=OVERDUE", admin).expect(200).body();
        assertThat(overdue.get("totalElements").asInt()).isEqualTo(1);
        assertThat(overdue.get("content").get(0).get("accruedFine").decimalValue()).isEqualByComparingTo("15.00");

        JsonNode result = post("/loans/" + loan.get("id") + "/return", admin, null).expect(200).body();
        assertThat(result.get("fine").get("amount").decimalValue()).isEqualByComparingTo("15.00");
        assertThat(result.get("holdReadyFor").get("memberName").asText()).isEqualTo("Diya");

        JsonNode myHolds = get("/me/holds", b[0]).expect(200).body();
        assertThat(myHolds.get(0).get("status").asText()).isEqualTo("READY");
        assertThat(get("/notifications/unread-count", b[0]).body().get("count").asInt()).isEqualTo(1);

        // The reserved copy can't go to someone else.
        assertThat(post("/loans/checkout", admin, Map.of("memberId", Long.valueOf(a[1]), "barcode", barcode(book, 0)))
                .expect(409).body().get("message").asText()).contains("hold shelf for Diya");

        JsonNode collected = post("/holds/" + hold.get("id") + "/checkout", admin, null).expect(201).body();
        assertThat(collected.get("memberName").asText()).isEqualTo("Diya");
        assertThat(get("/me/holds", b[0]).body().size()).isZero();

        // Aarav pays the late fee at the desk.
        JsonNode fines = get("/fines?memberId=" + a[1], admin).expect(200).body();
        assertThat(fines.get("totalElements").asInt()).isEqualTo(1);
        post("/fines/" + fines.get("content").get(0).get("id") + "/pay", admin, null).expect(200);
        assertThat(get("/me/summary", a[0]).body().get("outstandingFines").decimalValue()).isEqualByComparingTo("0");
    }

    @Test
    void finesCapPerLoan() throws Exception {
        JsonNode book = newBook("Sapiens", "Yuval Noah Harari", "History", 1);
        String[] a = newMember("Rohan");
        post("/loans/checkout", admin, Map.of("cardNumber", a[2], "barcode", barcode(book, 0))).expect(201);
        clock.advance(Duration.ofDays(200));
        JsonNode result = post("/loans/return", admin, Map.of("barcode", barcode(book, 0))).expect(200).body();
        assertThat(result.get("fine").get("amount").decimalValue()).isEqualByComparingTo("200.00");
    }

    @Test
    void unpaidFinesAndLoanLimitBlockBorrowing() throws Exception {
        JsonNode book = newBook("Clean Code", "Robert C. Martin", "Technology", 6);
        String[] a = newMember("Ishaan");
        post("/fines", admin, Map.of("memberId", Long.valueOf(a[1]), "amount", 100, "reason", "DAMAGE")).expect(201);
        assertThat(post("/loans/checkout", admin, Map.of("cardNumber", a[2], "barcode", barcode(book, 0)))
                .expect(409).body().get("message").asText()).contains("unpaid fines");
        assertThat(post("/holds", a[0], Map.of("bookId", book.get("id").asLong())).expect(409).body().get("message").asText())
                .contains("unpaid fines");

        JsonNode fine = get("/fines?memberId=" + a[1], admin).body().get("content").get(0);
        post("/fines/" + fine.get("id") + "/waive", admin, Map.of("note", "First time")).expect(200);

        for (int i = 0; i < 5; i++) {
            post("/loans/checkout", admin, Map.of("cardNumber", a[2], "barcode", barcode(book, i))).expect(201);
        }
        assertThat(post("/loans/checkout", admin, Map.of("cardNumber", a[2], "barcode", barcode(book, 5)))
                .expect(409).body().get("message").asText()).contains("most allowed");
    }

    @Test
    void holdOnAnAvailableBookIsReadyAtOnceAndExpiresIfNotCollected() throws Exception {
        JsonNode book = newBook("The Hobbit", "J.R.R. Tolkien", "Fantasy", 1);
        String[] a = newMember("Meera");
        String[] b = newMember("Sara");

        JsonNode hold = post("/holds", a[0], Map.of("bookId", book.get("id").asLong())).expect(201).body();
        assertThat(hold.get("status").asText()).isEqualTo("READY");
        post("/holds", a[0], Map.of("bookId", book.get("id").asLong())).expect(409);

        JsonNode second = post("/holds", b[0], Map.of("bookId", book.get("id").asLong())).expect(201).body();
        assertThat(second.get("status").asText()).isEqualTo("WAITING");

        clock.advance(Duration.ofDays(4));
        assertThat(holdService.expireOverdueHolds()).isEqualTo(1);
        JsonNode bHolds = get("/me/holds", b[0]).body();
        assertThat(bHolds.get(0).get("status").asText()).isEqualTo("READY");
        assertThat(get("/me/holds", a[0]).body().size()).isZero();

        // Cancelling a ready hold frees the copy for the shelf.
        delete("/holds/" + second.get("id"), b[0]).expect(204);
        assertThat(get("/books/" + book.get("id"), null).body().get("availableCopies").asInt()).isEqualTo(1);
    }

    @Test
    void remindersAreSentOnceForDueSoonAndOverdue() throws Exception {
        JsonNode book = newBook("Atomic Habits", "James Clear", "Self-help", 1);
        String[] a = newMember("Vihaan");
        post("/loans/checkout", admin, Map.of("cardNumber", a[2], "barcode", barcode(book, 0))).expect(201);

        clock.advance(Duration.ofDays(13));
        assertThat(circulation.sendReminders()).isEqualTo(1);
        assertThat(circulation.sendReminders()).isZero();
        clock.advance(Duration.ofDays(2));
        assertThat(circulation.sendReminders()).isEqualTo(1);

        JsonNode notes = get("/notifications", a[0]).body();
        assertThat(notes.get(0).get("type").asText()).isEqualTo("OVERDUE");
        post("/notifications/read-all", a[0], null).expect(204);
        assertThat(get("/notifications/unread-count", a[0]).body().get("count").asInt()).isZero();
    }

    @Test
    void lostItemChargesTheReplacementFee() throws Exception {
        JsonNode book = newBook("Educated", "Tara Westover", "Biography", 1);
        String[] a = newMember("Ananya");
        JsonNode loan = post("/loans/checkout", admin, Map.of("cardNumber", a[2], "barcode", barcode(book, 0))).expect(201).body();
        post("/loans/" + loan.get("id") + "/lost", admin, null).expect(200);
        assertThat(get("/me/summary", a[0]).body().get("outstandingFines").decimalValue()).isEqualByComparingTo("500.00");
        assertThat(get("/books/" + book.get("id"), null).body().get("totalCopies").asInt()).isZero();
    }

    @Test
    void dashboardCountsActivity() throws Exception {
        JsonNode book = newBook("Deep Work", "Cal Newport", "Self-help", 2);
        String[] a = newMember("Asha");
        post("/loans/checkout", admin, Map.of("cardNumber", a[2], "barcode", barcode(book, 0))).expect(201);
        JsonNode d = get("/dashboard", admin).expect(200).body();
        assertThat(d.get("totals").get("activeLoans").asInt()).isEqualTo(1);
        assertThat(d.get("loansByDay").size()).isEqualTo(30);
        assertThat(d.get("loansByDay").get(29).get("checkouts").asInt()).isEqualTo(1);
        assertThat(d.get("popularBooks").get(0).get("title").asText()).isEqualTo("Deep Work");
        assertThat(d.get("recentActivity").get(0).get("details").asText()).isEqualTo("checked out Deep Work to Asha");
    }
}
