package com.shelfwise;

import com.fasterxml.jackson.databind.JsonNode;
import com.shelfwise.storage.FileStorage;
import com.shelfwise.support.ApiTest;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MvcResult;

import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;

class FileStorageTest extends ApiTest {

    @Autowired FileStorage storage;

    private static final byte[] PNG = {(byte) 0x89, 'P', 'N', 'G', 13, 10, 26, 10, 0, 0, 0, 13};
    private static final byte[] PDF = "%PDF-1.7\nA tiny book\n%%EOF".getBytes(StandardCharsets.US_ASCII);

    private Response upload(String path, String token, String name, byte[] data) throws Exception {
        var req = multipart("/api" + path).file(new MockMultipartFile("file", name, "application/octet-stream", data));
        if (token != null) req.header("Authorization", "Bearer " + token);
        MvcResult r = mvc.perform(req).andReturn();
        String text = r.getResponse().getContentAsString();
        return new Response(r.getResponse().getStatus(), text.isBlank() ? null : json.readTree(text));
    }

    private MvcResult raw(String url) throws Exception {
        return mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get(java.net.URI.create(url))).andReturn();
    }

    @Test
    void staffUploadACoverThatAnyoneCanSee() throws Exception {
        JsonNode book = newBook("Cover Story", "Ann Author", "Fiction", 1);
        String id = book.get("id").asText();
        String member = newMember("Mia")[0];

        upload("/books/" + id + "/cover", member, "cover.png", PNG).expect(403);
        upload("/books/" + id + "/cover", admin, "cover.png", "<html>".getBytes()).expect(400);
        upload("/books/" + id + "/cover", admin, "cover.exe", PNG).expect(400);

        JsonNode detail = upload("/books/" + id + "/cover", admin, "cover.png", PNG).expect(200).body();
        String url = detail.get("coverUrl").asText();
        assertThat(url).startsWith("/api/files/covers/" + id + "-").endsWith(".png");

        MvcResult img = raw(url);
        assertThat(img.getResponse().getStatus()).isEqualTo(200);
        assertThat(img.getResponse().getContentType()).isEqualTo("image/png");
        assertThat(img.getResponse().getContentAsByteArray()).isEqualTo(PNG);

        // A new cover replaces the old file; pointing the book at another address removes the upload.
        String second = upload("/books/" + id + "/cover", admin, "again.png", PNG).expect(200).body().get("coverUrl").asText();
        assertThat(raw(url).getResponse().getStatus()).isEqualTo(404);
        put("/books/" + id, admin, Map.of("title", "Cover Story", "authors", "Ann Author",
                "coverUrl", "https://example.com/c.jpg")).expect(200);
        assertThat(raw(second).getResponse().getStatus()).isEqualTo(404);
        assertThat(raw("/api/files/covers/..%2Fsecret").getResponse().getStatus()).isIn(400, 404);
    }

    @Test
    void membersDownloadABookFileThroughAShortLivedLink() throws Exception {
        JsonNode book = newBook("Filed Away", "Ann Author", "Fiction", 1);
        String id = book.get("id").asText();
        assertThat(book.get("file").isNull()).isTrue();
        upload("/books/" + id + "/file", admin, "notes.pdf", "not a pdf".getBytes()).expect(400);

        JsonNode detail = upload("/books/" + id + "/file", admin, "Filed Away (2nd ed).pdf", PDF).expect(200).body();
        assertThat(detail.get("file").get("name").asText()).isEqualTo("Filed-Away-2nd-ed-.pdf");
        assertThat(detail.get("file").get("size").asLong()).isEqualTo(PDF.length);

        get("/books/" + id + "/file", null).expect(401);
        String member = newMember("Max")[0];
        JsonNode link = get("/books/" + id + "/file", member).expect(200).body();
        String url = link.get("url").asText();
        assertThat(url).startsWith("/api/files/download?");

        MvcResult file = raw(url);
        assertThat(file.getResponse().getStatus()).isEqualTo(200);
        assertThat(file.getResponse().getContentAsByteArray()).isEqualTo(PDF);
        assertThat(file.getResponse().getHeader("Content-Disposition")).startsWith("attachment; filename=\"Filed-Away-2nd-ed-.pdf\"");

        assertThat(raw(url.replace("sig=", "sig=0")).getResponse().getStatus()).isEqualTo(403);
        assertThat(raw(url.replace("key=books", "key=covers")).getResponse().getStatus()).isEqualTo(403);
        clock.advance(Duration.ofMinutes(16));
        assertThat(raw(url).getResponse().getStatus()).isEqualTo(403);

        String key = url.substring(url.indexOf("key=") + 4, url.indexOf('&')).replace("%2F", "/");
        delete("/books/" + id + "/file", member).expect(403);
        assertThat(delete("/books/" + id + "/file", admin).expect(200).body().get("file").isNull()).isTrue();
        assertThatThrownBy(() -> storage.open(key)).isInstanceOf(FileStorage.StoredFileMissingException.class);
        get("/books/" + id + "/file", member).expect(404);
    }

    @Test
    void deletingABookRemovesItsFilesAndAdminsSeeWhereFilesAreKept() throws Exception {
        JsonNode book = newBook("Short Lived", "Ann Author", "Fiction", 1);
        String id = book.get("id").asText();
        upload("/books/" + id + "/file", admin, "story.txt", "Once upon a time.".getBytes()).expect(200);
        String url = get("/books/" + id + "/file", admin).expect(200).body().get("url").asText();
        String key = url.substring(url.indexOf("key=") + 4, url.indexOf('&')).replace("%2F", "/");
        try (InputStream in = storage.open(key)) {
            assertThat(new String(in.readAllBytes(), StandardCharsets.UTF_8)).isEqualTo("Once upon a time.");
        }

        JsonNode status = get("/admin/storage", admin).expect(200).body();
        assertThat(status.get("kind").asText()).isEqualTo("local");
        assertThat(status.get("bookFiles").asLong()).isGreaterThanOrEqualTo(1);
        get("/admin/storage", newMember("Nia")[0]).expect(403);

        upload("/books/" + id + "/cover", admin, "cover.png", PNG).expect(200);
        delete("/books/" + id + "/file", admin).expect(200);
        delete("/books/" + id, admin).expect(204);
        assertThatThrownBy(() -> storage.open(key)).isInstanceOf(FileStorage.StoredFileMissingException.class);
    }
}
