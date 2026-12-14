package com.shelfwise.support;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request;

/** Base for API tests: an in-memory database rolled back after each test and a clock tests control. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Transactional
@Import(ApiTest.ClockConfig.class)
public abstract class ApiTest {

    public static final Instant START = Instant.parse("2026-03-02T09:00:00Z");
    private static final AtomicInteger SEQ = new AtomicInteger();

    @TestConfiguration
    public static class ClockConfig {
        @Bean
        @Primary
        public MutableClock testClock() {
            return new MutableClock(START);
        }

        @Bean
        @Primary
        public FakeGutenberg fakeGutenberg() {
            return new FakeGutenberg();
        }
    }

    @Autowired protected MockMvc mvc;
    @Autowired protected ObjectMapper json;
    @Autowired protected MutableClock clock;
    @Autowired protected FakeGutenberg gutenberg;

    protected String admin;

    @BeforeEach
    void baseSetUp() throws Exception {
        clock.set(START);
        gutenberg.clear();
        admin = login("admin@library.local", "admin123");
    }

    public record Response(int status, JsonNode body) {
        public Response expect(int expected) {
            assertThat(status).as("HTTP status, body: %s", body).isEqualTo(expected);
            return this;
        }
    }

    protected Response call(HttpMethod method, String path, String token, Object body) throws Exception {
        MockHttpServletRequestBuilder req = request(method, "/api" + path);
        if (token != null) req.header("Authorization", "Bearer " + token);
        if (body != null) req.contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body));
        MvcResult result = mvc.perform(req).andReturn();
        String text = result.getResponse().getContentAsString();
        return new Response(result.getResponse().getStatus(), text.isBlank() ? null : json.readTree(text));
    }

    protected Response get(String path, String token) throws Exception { return call(HttpMethod.GET, path, token, null); }
    protected Response post(String path, String token, Object body) throws Exception { return call(HttpMethod.POST, path, token, body); }
    protected Response put(String path, String token, Object body) throws Exception { return call(HttpMethod.PUT, path, token, body); }
    protected Response delete(String path, String token) throws Exception { return call(HttpMethod.DELETE, path, token, null); }

    protected String login(String email, String password) throws Exception {
        return post("/auth/login", null, Map.of("email", email, "password", password)).expect(200).body().get("token").asText();
    }

    /** Registers a new member and returns [token, id, cardNumber]. */
    protected String[] newMember(String name) throws Exception {
        String email = "m" + SEQ.incrementAndGet() + "@test.local";
        JsonNode body = post("/auth/register", null, Map.of("fullName", name, "email", email, "password", "password1"))
                .expect(201).body();
        return new String[]{body.get("token").asText(), body.get("user").get("id").asText(),
                body.get("user").get("cardNumber").asText()};
    }

    /** Creates a book with the given number of copies and returns its detail. */
    protected JsonNode newBook(String title, String author, String genre, int copies) throws Exception {
        return post("/books", admin, Map.of("title", title, "authors", author, "genre", genre, "copies", copies,
                "language", "English")).expect(201).body();
    }
}
