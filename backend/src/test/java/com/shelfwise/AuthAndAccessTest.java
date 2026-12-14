package com.shelfwise;

import com.shelfwise.support.ApiTest;
import org.junit.jupiter.api.Test;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

class AuthAndAccessTest extends ApiTest {

    @Test
    void registerThenSeeOwnProfile() throws Exception {
        String[] m = newMember("Asha Verma");
        var me = get("/auth/me", m[0]).expect(200).body();
        assertThat(me.get("fullName").asText()).isEqualTo("Asha Verma");
        assertThat(me.get("role").asText()).isEqualTo("MEMBER");
        assertThat(me.get("cardNumber").asText()).startsWith("LIB-");
    }

    @Test
    void duplicateEmailIsRejected() throws Exception {
        post("/auth/register", null, Map.of("fullName", "A", "email", "dup@test.local", "password", "password1")).expect(201);
        var body = post("/auth/register", null, Map.of("fullName", "B", "email", "DUP@test.local", "password", "password1"))
                .expect(409).body();
        assertThat(body.get("message").asText()).contains("already exists");
    }

    @Test
    void validationErrorsNameTheField() throws Exception {
        var body = post("/auth/register", null, Map.of("fullName", "", "email", "not-an-email", "password", "short"))
                .expect(400).body();
        assertThat(body.get("fieldErrors").has("email")).isTrue();
        assertThat(body.get("fieldErrors").has("password")).isTrue();
        assertThat(body.get("fieldErrors").has("fullName")).isTrue();
    }

    @Test
    void wrongPasswordIsUnauthorized() throws Exception {
        post("/auth/login", null, Map.of("email", "admin@library.local", "password", "nope")).expect(401);
    }

    @Test
    void catalogueIsPublicButCirculationIsNot() throws Exception {
        get("/books", null).expect(200);
        get("/settings", null).expect(200);
        get("/loans", null).expect(401);
        get("/books/export", null).expect(401);
        get("/loans", "not-a-token").expect(401);
    }

    @Test
    void membersCantUseStaffTools() throws Exception {
        String[] m = newMember("Kabir");
        post("/books", m[0], Map.of("title", "X", "authors", "Y")).expect(403);
        get("/dashboard", m[0]).expect(403);
        get("/users", m[0]).expect(403);
        put("/settings", m[0], Map.of()).expect(403);
    }

    @Test
    void onlyAdminsCreateStaff() throws Exception {
        var lib = post("/users", admin, Map.of("fullName", "Lib", "email", "lib@test.local", "password", "password1",
                "role", "LIBRARIAN")).expect(201).body();
        String libToken = login("lib@test.local", "password1");
        post("/users", libToken, Map.of("fullName", "Other", "email", "o@test.local", "password", "password1",
                "role", "ADMIN")).expect(403);
        post("/users", libToken, Map.of("fullName", "Member", "email", "mm@test.local", "password", "password1"))
                .expect(201);
        delete("/users/" + lib.get("id").asText(), libToken).expect(403);
    }

    @Test
    void changePasswordNeedsTheCurrentOne() throws Exception {
        String[] m = newMember("Meera");
        post("/auth/me/password", m[0], Map.of("currentPassword", "wrong", "newPassword", "newpassword")).expect(400);
        post("/auth/me/password", m[0], Map.of("currentPassword", "password1", "newPassword", "newpassword")).expect(204);
    }

    @Test
    void adminUpdatesLendingPolicy() throws Exception {
        var s = get("/settings", null).expect(200).body();
        var updated = Map.of("libraryName", "City Library", "currency", "USD", "loanDays", 21, "renewalDays", 7,
                "maxRenewals", 1, "maxActiveLoans", 3, "finePerDay", 0.5, "maxFinePerLoan", 10,
                "lostItemFee", 25, "holdPickupDays", 5);
        var body = new java.util.HashMap<String, Object>(updated);
        body.put("fineBlockThreshold", s.get("fineBlockThreshold").decimalValue());
        put("/settings", admin, body).expect(200);
        assertThat(get("/settings", null).body().get("libraryName").asText()).isEqualTo("City Library");
        body.put("currency", "rupees");
        assertThat(put("/settings", admin, body).expect(400).body().get("fieldErrors").has("currency")).isTrue();
    }
}
