package com.shelfwise.service;

import org.junit.jupiter.api.Test;

import java.io.BufferedReader;
import java.io.StringReader;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

class CatalogueCsvServiceTest {

    private static List<List<String>> parse(String s) throws Exception {
        return CatalogueCsvService.parse(new BufferedReader(new StringReader(s)));
    }

    @Test
    void parsesQuotesCommasAndLineBreaks() throws Exception {
        var rows = parse("a,b,c\r\n\"x, y\",\"he said \"\"hi\"\"\",\"line1\nline2\"\nlast,,end");
        assertThat(rows).containsExactly(
                List.of("a", "b", "c"),
                List.of("x, y", "he said \"hi\"", "line1\nline2"),
                List.of("last", "", "end"));
    }

    @Test
    void quotesOnlyWhenNeededAndNeutralisesFormulas() {
        assertThat(CatalogueCsvService.quote("plain")).isEqualTo("plain");
        assertThat(CatalogueCsvService.quote("a,b")).isEqualTo("\"a,b\"");
        assertThat(CatalogueCsvService.quote("=HYPERLINK(1)")).isEqualTo("'=HYPERLINK(1)");
        assertThat(CatalogueCsvService.quote(null)).isEmpty();
    }
}
