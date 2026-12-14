package com.shelfwise.gutenberg;

/** Reads files from Project Gutenberg. Swapped for a fake in tests. */
public interface GutenbergClient {

    /** The plain UTF-8 text of an ebook, or null when Project Gutenberg has no text file for it. */
    String fetchText(int gutenbergId);

    /** The catalogue record (RDF/XML) of an ebook, or null when there is no such ebook. */
    String fetchRdf(int gutenbergId);
}
