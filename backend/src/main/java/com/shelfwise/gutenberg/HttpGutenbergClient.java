package com.shelfwise.gutenberg;

import com.shelfwise.web.ApiException;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

/**
 * Downloads from www.gutenberg.org only. Addresses are built from the ebook number, and redirects are
 * followed only while they stay on gutenberg.org, so nothing a user types can make the server call elsewhere.
 */
@Component
public class HttpGutenbergClient implements GutenbergClient {

    private static final Logger log = LoggerFactory.getLogger(HttpGutenbergClient.class);
    private static final int MAX_BYTES = 12 * 1024 * 1024;

    private final HttpClient http = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(10))
            .followRedirects(HttpClient.Redirect.NEVER)
            .build();

    @Override
    public String fetchText(int id) {
        for (String url : List.of(
                "https://www.gutenberg.org/cache/epub/" + id + "/pg" + id + ".txt",
                "https://www.gutenberg.org/ebooks/" + id + ".txt.utf-8")) {
            String body = get(url);
            if (body != null) return body;
        }
        return null;
    }

    @Override
    public String fetchRdf(int id) {
        return get("https://www.gutenberg.org/cache/epub/" + id + "/pg" + id + ".rdf");
    }

    private String get(String start) {
        URI uri = URI.create(start);
        try {
            for (int hop = 0; hop < 4; hop++) {
                HttpRequest req = HttpRequest.newBuilder(uri)
                        .timeout(Duration.ofSeconds(30))
                        .header("User-Agent", "Shelfwise library app")
                        .GET().build();
                HttpResponse<InputStream> res = http.send(req, HttpResponse.BodyHandlers.ofInputStream());
                int status = res.statusCode();
                if (status >= 300 && status < 400) {
                    res.body().close();
                    String location = res.headers().firstValue("Location").orElse(null);
                    if (location == null) return null;
                    URI next = uri.resolve(location);
                    if (!"https".equals(next.getScheme()) || next.getHost() == null
                            || !(next.getHost().equals("gutenberg.org") || next.getHost().endsWith(".gutenberg.org"))) {
                        return null;
                    }
                    uri = next;
                    continue;
                }
                if (status == 404) {
                    res.body().close();
                    return null;
                }
                if (status != 200) {
                    res.body().close();
                    throw new IOException("HTTP " + status);
                }
                try (InputStream in = res.body()) {
                    return new String(readCapped(in), StandardCharsets.UTF_8);
                }
            }
            return null;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw unavailable();
        } catch (IOException e) {
            log.warn("Couldn't download {}: {}", uri, e.getMessage());
            throw unavailable();
        }
    }

    private static byte[] readCapped(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[64 * 1024];
        int n;
        while ((n = in.read(buf)) > 0) {
            out.write(buf, 0, n);
            if (out.size() > MAX_BYTES) throw new IOException("file is larger than " + MAX_BYTES + " bytes");
        }
        return out.toByteArray();
    }

    private static ApiException unavailable() {
        return new ApiException(HttpStatus.BAD_GATEWAY, "Project Gutenberg didn't answer. Try again in a minute.");
    }
}
