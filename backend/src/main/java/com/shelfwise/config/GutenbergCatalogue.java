package com.shelfwise.config;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.core.io.ClassPathResource;

import java.io.IOException;
import java.io.InputStream;
import java.util.List;

/**
 * About a thousand public-domain books from Project Gutenberg, bundled as
 * {@code catalog/gutenberg-books.json}. The file is built by {@code scripts/catalog/fetch-gutenberg.mjs}.
 */
public final class GutenbergCatalogue {

    public static final String RESOURCE = "catalog/gutenberg-books.json";

    public record Entry(int gutenbergId, String title, String subtitle, String authors, String genre,
                        List<String> tags, String description, String coverUrl, int downloads) {

        public String readUrl() {
            return "https://www.gutenberg.org/ebooks/" + gutenbergId;
        }
    }

    private GutenbergCatalogue() {}

    /** The bundled books, most downloaded first within each genre, or an empty list when the file is missing. */
    public static List<Entry> load() {
        ClassPathResource file = new ClassPathResource(RESOURCE);
        if (!file.exists()) return List.of();
        ObjectMapper json = new ObjectMapper().configure(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES, false);
        try (InputStream in = file.getInputStream()) {
            return json.readValue(in, new TypeReference<>() {});
        } catch (IOException e) {
            throw new IllegalStateException("Couldn't read " + RESOURCE, e);
        }
    }
}
