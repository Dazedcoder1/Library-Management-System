package com.shelfwise;

import com.fasterxml.jackson.databind.JsonNode;
import com.shelfwise.support.ApiTest;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockMultipartFile;

import java.nio.charset.StandardCharsets;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;

class CatalogueTest extends ApiTest {

    @Test
    void searchFiltersAndSorts() throws Exception {
        newBook("Dune", "Frank Herbert", "Science Fiction", 1);
        newBook("The Martian", "Andy Weir", "Science Fiction", 0);
        newBook("Pride and Prejudice", "Jane Austen", "Classics", 2);

        assertThat(get("/books?q=weir", null).body().get("totalElements").asInt()).isEqualTo(1);
        assertThat(get("/books?q=frank dune", null).body().get("totalElements").asInt()).isEqualTo(1);
        assertThat(get("/books?genre=science fiction", null).body().get("totalElements").asInt()).isEqualTo(2);
        assertThat(get("/books?genre=Science Fiction&available=true", null).body().get("content").get(0).get("title").asText())
                .isEqualTo("Dune");
        assertThat(get("/books?sort=title", null).body().get("content").get(0).get("title").asText()).isEqualTo("Dune");

        JsonNode genres = get("/books/genres", null).expect(200).body();
        assertThat(genres.get(0).get("genre").asText()).isEqualTo("Science Fiction");
        assertThat(genres.get(0).get("count").asInt()).isEqualTo(2);
    }

    @Test
    void duplicateIsbnIsRejected() throws Exception {
        post("/books", admin, Map.of("title", "A", "authors", "B", "isbn", "978-0-441-17271-9")).expect(201);
        assertThat(post("/books", admin, Map.of("title", "C", "authors", "D", "isbn", "9780441172719")).expect(409)
                .body().get("message").asText()).contains("ISBN");
    }

    @Test
    void booksCanLinkToAFreeOnlineEdition() throws Exception {
        String id = post("/books", admin, Map.of("title", "Frankenstein", "authors", "Mary Shelley",
                "readUrl", "https://www.gutenberg.org/ebooks/84")).expect(201).body().get("id").asText();
        assertThat(get("/books/" + id, null).body().get("readUrl").asText()).isEqualTo("https://www.gutenberg.org/ebooks/84");

        assertThat(post("/books", admin, Map.of("title", "X", "authors", "Y", "readUrl", "javascript:alert(1)"))
                .expect(400).body().get("fieldErrors").has("readUrl")).isTrue();
    }

    @Test
    void reviewsUpdateTheAverageRating() throws Exception {
        JsonNode book = newBook("Sapiens", "Yuval Noah Harari", "History", 1);
        String id = book.get("id").asText();
        String[] a = newMember("A");
        String[] b = newMember("B");
        post("/books/" + id + "/reviews", a[0], Map.of("rating", 5, "comment", "Brilliant")).expect(200);
        post("/books/" + id + "/reviews", b[0], Map.of("rating", 3)).expect(200);
        // A second review from the same member replaces the first.
        post("/books/" + id + "/reviews", b[0], Map.of("rating", 4)).expect(200);

        JsonNode detail = get("/books/" + id, a[0]).body();
        assertThat(detail.get("averageRating").asDouble()).isEqualTo(4.5);
        assertThat(detail.get("ratingCount").asInt()).isEqualTo(2);
        assertThat(detail.get("myReview").get("rating").asInt()).isEqualTo(5);

        JsonNode reviews = get("/books/" + id + "/reviews", null).body();
        String bReview = reviews.get(0).get("memberName").asText().equals("B") ? reviews.get(0).get("id").asText()
                : reviews.get(1).get("id").asText();
        delete("/reviews/" + bReview, a[0]).expect(403);
        delete("/reviews/" + bReview, admin).expect(204);
        assertThat(get("/books/" + id, null).body().get("averageRating").asDouble()).isEqualTo(5.0);

        assertThat(post("/books/" + id + "/reviews", a[0], Map.of("rating", 9)).expect(400).body()
                .get("fieldErrors").has("rating")).isTrue();
    }

    @Test
    void copiesCanBeAddedWithdrawnAndBooksOnLoanCantBeDeleted() throws Exception {
        JsonNode book = newBook("Clean Code", "Robert C. Martin", "Technology", 1);
        String id = book.get("id").asText();
        JsonNode added = post("/books/" + id + "/copies", admin, Map.of("count", 2, "shelfLocation", "T-3")).expect(201).body();
        assertThat(added.size()).isEqualTo(2);
        assertThat(get("/books/" + id, null).body().get("totalCopies").asInt()).isEqualTo(3);

        call(org.springframework.http.HttpMethod.PATCH, "/copies/" + added.get(0).get("id"), admin,
                Map.of("status", "WITHDRAWN")).expect(200);
        assertThat(get("/books/" + id, null).body().get("totalCopies").asInt()).isEqualTo(2);

        String[] m = newMember("Reader");
        post("/loans/checkout", admin, Map.of("cardNumber", m[2], "barcode", book.get("copies").get(0).get("barcode").asText()))
                .expect(201);
        delete("/books/" + id, admin).expect(409);
        call(org.springframework.http.HttpMethod.PATCH, "/copies/" + book.get("copies").get(0).get("id"), admin,
                Map.of("status", "DAMAGED")).expect(409);
    }

    @Test
    void booksWithoutHistoryCanBeDeleted() throws Exception {
        JsonNode book = newBook("Temp", "Someone", "Fiction", 2);
        delete("/books/" + book.get("id"), admin).expect(204);
        get("/books/" + book.get("id"), null).expect(404);
    }

    @Test
    void csvImportAndExportRoundTrip() throws Exception {
        String csv = """
                isbn,title,authors,genre,publishedYear,tags,copies,description
                9780451524935,1984,George Orwell,Classics,1949,dystopia;politics,2,"Big Brother, watching"
                9780451524935,1984 again,George Orwell,Classics,1949,,1,
                ,No author,,Classics,,,,
                ,"The ""Quoted"" Book","Doe, Jane",Fiction,2020,,1,
                """;
        var file = new MockMultipartFile("file", "books.csv", "text/csv", csv.getBytes(StandardCharsets.UTF_8));
        var res = mvc.perform(multipart("/api/books/import").file(file).header("Authorization", "Bearer " + admin)).andReturn();
        JsonNode result = json.readTree(res.getResponse().getContentAsString());
        assertThat(res.getResponse().getStatus()).isEqualTo(200);
        assertThat(result.get("imported").asInt()).isEqualTo(2);
        assertThat(result.get("skipped").asInt()).isEqualTo(2);

        JsonNode orwell = get("/books?q=orwell", null).body().get("content").get(0);
        assertThat(orwell.get("totalCopies").asInt()).isEqualTo(2);
        JsonNode detail = get("/books/" + orwell.get("id"), null).body();
        assertThat(detail.get("tags").toString()).isEqualTo("[\"dystopia\",\"politics\"]");
        assertThat(detail.get("description").asText()).isEqualTo("Big Brother, watching");
        assertThat(get("/books?q=quoted", null).body().get("content").get(0).get("authors").asText()).isEqualTo("Doe, Jane");

        String exported = mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get("/api/books/export").header("Authorization", "Bearer " + admin))
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        assertThat(exported).contains("isbn,title,subtitle,authors");
        assertThat(exported).contains("\"Big Brother, watching\"");
        assertThat(exported).contains("\"The \"\"Quoted\"\" Book\"");
    }
}
