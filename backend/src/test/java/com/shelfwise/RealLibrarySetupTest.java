package com.shelfwise;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.shelfwise.config.GutenbergCatalogue;
import com.shelfwise.repository.BookRepository;
import com.shelfwise.repository.CopyRepository;
import com.shelfwise.repository.UserRepository;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

/** Boots a real library: no demo data, no admin password set, so the first visitor creates the admin account. */
@SpringBootTest(properties = {"app.seed-demo=false", "app.seed-free-books=true", "app.admin-password="})
@AutoConfigureMockMvc
@ActiveProfiles("test")
class RealLibrarySetupTest {

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired UserRepository users;
    @Autowired BookRepository books;
    @Autowired CopyRepository copies;

    @Test
    void firstVisitorCreatesTheAdminAndEveryBookOpensInTheReader() throws Exception {
        // No accounts and no sample data, only the free books as online editions.
        assertThat(users.count()).isZero();
        assertThat(books.count()).isEqualTo(GutenbergCatalogue.load().size());
        assertThat(copies.count()).isZero();
        JsonNode status = call(get("/api/auth/setup"), null, 200);
        assertThat(status.get("needsSetup").asBoolean()).isTrue();
        assertThat(status.get("demoAccounts").asBoolean()).isFalse();

        JsonNode page = call(get("/api/books?size=5"), null, 200);
        long id = page.get("content").get(0).get("id").asLong();
        assertThat(call(get("/api/books/" + id), null, 200).get("readable").asBoolean()).isTrue();

        // A short password is refused.
        call(post("/api/auth/setup"), Map.of("fullName", "Asha Rao", "email", "asha@example.com", "password", "short"), 400);

        JsonNode done = call(post("/api/auth/setup"), Map.of("fullName", "Asha Rao", "email", "asha@example.com",
                "password", "a-long-password", "libraryName", "City Library"), 200);
        assertThat(done.get("token").asText()).isNotBlank();
        assertThat(done.get("user").get("role").asText()).isEqualTo("ADMIN");
        assertThat(call(get("/api/settings"), null, 200).get("libraryName").asText()).isEqualTo("City Library");

        // Only once: after that the page is closed and the admin signs in normally.
        call(post("/api/auth/setup"), Map.of("fullName", "Someone Else", "email", "else@example.com",
                "password", "another-password"), 409);
        assertThat(call(get("/api/auth/setup"), null, 200).get("needsSetup").asBoolean()).isFalse();
        call(post("/api/auth/login"), Map.of("email", "asha@example.com", "password", "a-long-password"), 200);
        call(post("/api/auth/login"), Map.of("email", "admin@library.local", "password", "admin123"), 401);
        assertThat(users.count()).isEqualTo(1);
    }

    private JsonNode call(org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder req, Object body,
                          int expected) throws Exception {
        if (body != null) req.contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body));
        MvcResult r = mvc.perform(req).andReturn();
        String text = r.getResponse().getContentAsString();
        assertThat(r.getResponse().getStatus()).as("status, body: %s", text).isEqualTo(expected);
        return text.isBlank() ? null : json.readTree(text);
    }
}
