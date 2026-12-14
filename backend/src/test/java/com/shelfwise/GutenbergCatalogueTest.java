package com.shelfwise;

import static org.assertj.core.api.Assertions.assertThat;

import com.shelfwise.config.GutenbergCatalogue;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.Test;

/** Checks the bundled list of free Project Gutenberg books. */
class GutenbergCatalogueTest {

    private static final Set<String> GENRES = Set.of(
            "Science Fiction", "Fantasy", "Horror", "Mystery", "Thriller", "Romance", "Historical Fiction",
            "Adventure", "Comics", "Children's", "Young Adult", "Poetry", "Drama", "Humor", "Biography",
            "Philosophy", "Self-Help", "Business", "Programming", "Technology", "Science", "History",
            "Classics", "Fiction");

    @Test
    void holdsAboutAThousandWellFormedBooks() {
        List<GutenbergCatalogue.Entry> entries = GutenbergCatalogue.load();
        assertThat(entries).hasSizeBetween(900, 1100);

        Set<Integer> ids = new HashSet<>();
        Set<String> genresSeen = new HashSet<>();
        for (GutenbergCatalogue.Entry e : entries) {
            assertThat(ids.add(e.gutenbergId())).as("duplicate id %s", e.gutenbergId()).isTrue();
            assertThat(e.title()).isNotBlank().hasSizeLessThanOrEqualTo(255);
            if (e.subtitle() != null) assertThat(e.subtitle()).hasSizeLessThanOrEqualTo(255);
            assertThat(e.authors()).isNotBlank().hasSizeLessThanOrEqualTo(500);
            assertThat(GENRES).as("genre of %s", e.title()).contains(e.genre());
            assertThat(e.readUrl()).isEqualTo("https://www.gutenberg.org/ebooks/" + e.gutenbergId());
            if (e.coverUrl() != null) assertThat(e.coverUrl()).startsWith("https://www.gutenberg.org/");
            if (e.description() != null) assertThat(e.description()).hasSizeLessThanOrEqualTo(2000);
            genresSeen.add(e.genre());
        }
        assertThat(genresSeen).hasSizeGreaterThanOrEqualTo(20);
    }
}
