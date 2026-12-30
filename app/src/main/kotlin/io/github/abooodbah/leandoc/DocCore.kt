package io.github.abooodbah.leandoc

/** The desktop app's C++ core: classifies, sanitizes and reports on a document. */
object DocCore {
    init {
        System.loadLibrary("leandoc")
    }

    /**
     * Opens [document] with the core's limits, except the input size, which is
     * [maximumInputBytes]. Never returns null in practice; null means the
     * result object could not be built.
     */
    @JvmStatic
    external fun open(document: ByteArray, maximumInputBytes: Long): OpenedDocument?

    // The reading places (ReadingPlaces). [store] is the text of their file.

    /** The place's part of the page's "document" message, or empty. */
    @JvmStatic
    external fun findPlace(store: ByteArray, contentKey: ByteArray, name: ByteArray): ByteArray?

    /** The store with [place] in it; null when it is not a place. */
    @JvmStatic
    external fun withPlace(store: ByteArray, contentKey: ByteArray, name: ByteArray, place: ByteArray, seconds: Long): ByteArray?
}

/**
 * [report] is the core's JSON report as UTF-8. [packageBytes] is the sanitized
 * package, present only for documents the reader renders. [contentKey] is the
 * hash the document's reading place is kept under.
 */
class OpenedDocument(val report: ByteArray, val packageBytes: ByteArray?, val contentKey: ByteArray)
