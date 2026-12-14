package com.shelfwise;

import com.fasterxml.jackson.databind.JsonNode;
import com.shelfwise.service.ReadingService;
import com.shelfwise.support.ApiTest;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

class ReadingAndAdminTest extends ApiTest {

    @Autowired ReadingService reading;

    private static final String TEXT = """
            The Project Gutenberg eBook of A Little Tale

            *** START OF THE PROJECT GUTENBERG EBOOK A LITTLE TALE ***

            CONTENTS

            CHAPTER I.
            CHAPTER II.

            CHAPTER I.

            %s

            CHAPTER II.

            %s

            *** END OF THE PROJECT GUTENBERG EBOOK A LITTLE TALE ***

            Licence text that readers shouldn't see.
            """.formatted("Once upon a time there was a reader. ".repeat(40), "And they read happily ever after. ".repeat(40));

    private JsonNode freeBook(int gid) throws Exception {
        Map<String, Object> body = new HashMap<>(Map.of("title", "A Little Tale", "authors", "Anon", "genre", "Fiction",
                "copies", 1, "language", "English"));
        body.put("readUrl", "https://www.gutenberg.org/ebooks/" + gid);
        return post("/books", admin, body).expect(201).body();
    }

    @Test
    void membersReadAFreeBookAndTheTextIsStoredAfterTheFirstRead() throws Exception {
        gutenberg.texts.put(4242, TEXT);
        JsonNode book = freeBook(4242);
        assertThat(book.get("readable").asBoolean()).isTrue();
        JsonNode plain = newBook("Not Free", "Someone", "Fiction", 1);
        assertThat(plain.get("readable").asBoolean()).isFalse();
        get("/books/" + plain.get("id") + "/text", null).expect(404);

        JsonNode text = get("/books/" + book.get("id") + "/text", null).expect(200).body();
        assertThat(text.get("text").asText()).startsWith("CONTENTS").doesNotContain("START OF", "Licence");
        assertThat(text.get("chapters")).extracting(c -> c.get("title").asText()).containsExactly("CHAPTER I.", "CHAPTER II.");

        // The second read comes from the database, not Project Gutenberg.
        reading.forget(book.get("id").asLong());
        get("/books/" + book.get("id") + "/text", null).expect(200);
        assertThat(gutenberg.textCalls.get()).isEqualTo(1);
    }

    @Test
    void readersKeepTheirPlaceFinishBooksAndSaveFavourites() throws Exception {
        JsonNode book = freeBook(77);
        long id = book.get("id").asLong();
        String[] m = newMember("Ira");

        put("/me/reading/" + id, m[0], Map.of("position", 500, "percent", 30)).expect(200);
        put("/me/reading/" + id, m[0], Map.of("position", 1, "percent", 130)).expect(400);
        put("/me/reading/" + id, null, Map.of("position", 1, "percent", 1)).expect(401);
        JsonNode detail = get("/books/" + id, m[0]).expect(200).body();
        assertThat(detail.get("myProgress").asDouble()).isEqualTo(30.0);

        JsonNode done = put("/me/reading/" + id, m[0], Map.of("position", 9000, "percent", 99)).expect(200).body();
        assertThat(done.get("finishedAt").isNull()).isFalse();
        JsonNode mine = get("/me/reading", m[0]).expect(200).body();
        assertThat(mine).hasSize(1);
        assertThat(mine.get(0).get("position").asInt()).isEqualTo(9000);

        put("/books/" + id + "/favorite", m[0], null).expect(204);
        put("/books/" + id + "/favorite", m[0], null).expect(204);
        assertThat(get("/me/favorites", m[0]).body()).hasSize(1);
        assertThat(get("/books/" + id, m[0]).body().get("favorite").asBoolean()).isTrue();

        put("/me/goal", m[0], Map.of("goal", 20)).expect(200);
        put("/me/goal", m[0], Map.of("goal", 0)).expect(400);
        JsonNode stats = get("/me/stats", m[0]).expect(200).body();
        assertThat(stats.get("readingGoal").asInt()).isEqualTo(20);
        assertThat(stats.get("finishedThisYear").asInt()).isEqualTo(1);
        assertThat(stats.get("saved").asInt()).isEqualTo(1);

        delete("/books/" + id + "/favorite", m[0]).expect(204);
        delete("/me/reading/" + id, m[0]).expect(204);
        assertThat(get("/me/reading", m[0]).body()).isEmpty();
        assertThat(get("/me/favorites", m[0]).body()).isEmpty();
    }

    @Test
    void adminSettingsCloseSignUpsTurnOffReadingAndShowAnAnnouncement() throws Exception {
        JsonNode settings = get("/settings", null).expect(200).body();
        Map<String, Object> body = json.convertValue(settings, Map.class);
        body.put("announcement", "Closed on Monday");
        body.put("allowRegistration", false);
        body.put("readerEnabled", false);
        JsonNode saved = put("/settings", admin, body).expect(200).body();
        assertThat(saved.get("announcement").asText()).isEqualTo("Closed on Monday");

        post("/auth/register", null, Map.of("fullName", "Late", "email", "late@test.local", "password", "password1")).expect(403);
        JsonNode book = freeBook(91);
        assertThat(book.get("readable").asBoolean()).isFalse();
        get("/books/" + book.get("id") + "/text", null).expect(403);
    }

    @Test
    void onlyAdminsUseThePortal() throws Exception {
        post("/users", admin, Map.of("fullName", "Lib", "email", "lib@test.local", "password", "password1", "role", "LIBRARIAN")).expect(201);
        String librarian = login("lib@test.local", "password1");
        get("/admin/overview", librarian).expect(403);
        get("/admin/overview", null).expect(401);

        newMember("Kabir");
        JsonNode overview = get("/admin/overview", admin).expect(200).body();
        assertThat(overview.get("users").get("total").asInt()).isGreaterThanOrEqualTo(3);
        assertThat(overview.get("signupsByDay")).hasSize(30);
    }

    @Test
    void adminsResetPasswordsAndSearchTheActivityLog() throws Exception {
        String[] m = newMember("Meera");
        post("/admin/users/" + m[1] + "/password", admin, Map.of("newPassword", "short")).expect(400);
        post("/admin/users/" + m[1] + "/password", admin, Map.of("newPassword", "a-brand-new-one")).expect(204);
        JsonNode user = get("/users/" + m[1], admin).body();
        login(user.get("email").asText(), "a-brand-new-one");

        JsonNode log = get("/admin/activity?action=PASSWORD_RESET", admin).expect(200).body();
        assertThat(log.get("content").get(0).get("details").asText()).contains("Meera");
        assertThat(get("/admin/activity/actions", admin).body()).extracting(JsonNode::asText).contains("PASSWORD_RESET");
    }

    @Test
    void bulkToolsChangeManyBooksAtOnceAndSkipTheOnesThatCantChange() throws Exception {
        JsonNode a = newBook("One", "A", "Fiction", 1);
        JsonNode b = newBook("Two", "B", "Fiction", 1);
        List<Long> ids = List.of(a.get("id").asLong(), b.get("id").asLong(), 999_999L);

        JsonNode moved = post("/admin/books/bulk", admin, Map.of("ids", ids, "action", "SET_GENRE", "genre", "Staff Picks")).expect(200).body();
        assertThat(moved.get("done").asInt()).isEqualTo(2);
        assertThat(moved.get("skipped").asInt()).isEqualTo(1);
        assertThat(get("/books/" + a.get("id"), null).body().get("genre").asText()).isEqualTo("Staff Picks");

        post("/admin/books/bulk", admin, Map.of("ids", ids, "action", "ADD_COPY")).expect(200);
        assertThat(get("/books/" + a.get("id"), null).body().get("totalCopies").asInt()).isEqualTo(2);

        // A book on loan can't be deleted; the other one goes.
        String[] m = newMember("Neel");
        post("/loans/checkout", admin, Map.of("cardNumber", m[2], "barcode", get("/books/" + a.get("id"), admin).body().get("copies").get(0).get("barcode").asText())).expect(201);
        JsonNode deleted = post("/admin/books/bulk", admin, Map.of("ids", ids.subList(0, 2), "action", "DELETE")).expect(200).body();
        assertThat(deleted.get("done").asInt()).isEqualTo(1);
        assertThat(deleted.get("errors").get(0).asText()).contains("One");
        get("/books/" + b.get("id"), null).expect(404);
    }

    @Test
    void adminsModerateReviews() throws Exception {
        JsonNode book = newBook("Rated", "R", "Fiction", 1);
        String[] m = newMember("Sana");
        post("/books/" + book.get("id") + "/reviews", m[0], Map.of("rating", 2, "comment", "Not for me")).expect(200);
        JsonNode list = get("/admin/reviews?rating=2&q=sana", admin).expect(200).body();
        assertThat(list.get("totalElements").asInt()).isEqualTo(1);
        assertThat(list.get("content").get(0).get("memberName").asText()).isEqualTo("Sana");
        delete("/reviews/" + list.get("content").get(0).get("id"), admin).expect(204);
        assertThat(get("/admin/reviews", admin).body().get("totalElements").asInt()).isZero();
    }

    @Test
    void adminsAddAFreeBookByItsProjectGutenbergNumber() throws Exception {
        gutenberg.records.put(1342, """
                <rdf:RDF>
                  <pgterms:ebook rdf:about="ebooks/1342">
                    <dcterms:title>Pride and Prejudice</dcterms:title>
                    <dcterms:creator><pgterms:agent><pgterms:name>Austen, Jane</pgterms:name></pgterms:agent></dcterms:creator>
                    <dcterms:language><rdf:Description><rdf:value rdf:datatype="x">en</rdf:value></rdf:Description></dcterms:language>
                    <dcterms:subject><rdf:Description><dcam:memberOf rdf:resource="http://purl.org/dc/terms/LCSH"/><rdf:value>Love stories</rdf:value></rdf:Description></dcterms:subject>
                    <dcterms:type><rdf:Description><rdf:value>Text</rdf:value></rdf:Description></dcterms:type>
                    <dcterms:rights>Public domain in the USA.</dcterms:rights>
                  </pgterms:ebook>
                </rdf:RDF>
                """);
        JsonNode book = post("/admin/gutenberg", admin, Map.of("gutenbergId", 1342, "copies", 2)).expect(201).body();
        assertThat(book.get("title").asText()).isEqualTo("Pride and Prejudice");
        assertThat(book.get("authors").asText()).isEqualTo("Jane Austen");
        assertThat(book.get("genre").asText()).isEqualTo("Romance");
        assertThat(book.get("readUrl").asText()).isEqualTo("https://www.gutenberg.org/ebooks/1342");
        assertThat(book.get("totalCopies").asInt()).isEqualTo(2);

        post("/admin/gutenberg", admin, Map.of("gutenbergId", 1342)).expect(409);
        post("/admin/gutenberg", admin, Map.of("gutenbergId", 5)).expect(404);
    }
}
