package io.github.abooodbah.leandoc

/**
 * What a tapped external link in a document does. The page follows links
 * inside the document itself and only posts links marked external.
 */
sealed interface LinkAction {
    /** Handed to another app, such as the browser or mail app. */
    data class External(val uri: String) : LinkAction

    /** The app says why, in the interface language. */
    data class Refuse(val reason: Reason) : LinkAction
    data object Ignore : LinkAction

    enum class Reason {
        /** Not web or mail, such as javascript: or file: (R.string.link_scheme_blocked). */
        SCHEME,

        /** A relative link to another file (R.string.link_other_files). */
        OTHER_FILE,
    }

    companion object {
        private val scheme = Regex("^([A-Za-z][A-Za-z0-9+.-]*):")

        fun forHref(href: String): LinkAction {
            val trimmed = href.trim()
            if (trimmed.isEmpty() || trimmed.startsWith("#")) return Ignore
            val match = scheme.find(trimmed)
            if (match != null) {
                return when (match.groupValues[1].lowercase()) {
                    "http", "https", "mailto" -> External(trimmed)
                    else -> Refuse(Reason.SCHEME)
                }
            }
            if (trimmed.startsWith("//")) {
                return Refuse(Reason.SCHEME)
            }
            // A shared file comes without access to the folder around it, so a
            // relative link has nothing to resolve against.
            return Refuse(Reason.OTHER_FILE)
        }
    }
}
