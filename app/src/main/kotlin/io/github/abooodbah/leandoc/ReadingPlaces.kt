package io.github.abooodbah.leandoc

import java.io.File
import java.io.IOException
import java.util.concurrent.Callable
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

/**
 * Where the reader stopped in each document (desktop SPEC 5.4), in one file
 * of the app's own. The core has the rules: it writes hashes and numbers,
 * never a name or text, for at most 1,000 documents.
 *
 * All use of the file runs on one thread, in order, so a document opened
 * right after another was left finds what that one saved. The thread belongs
 * to the process: a place saved as the activity goes is still written.
 */
class ReadingPlaces(folder: File) {
    private val file = File(folder, "places.txt")

    /** The place's part of the "document" message, or "". Waits; not for the main thread. */
    fun find(contentKey: ByteArray, name: String): String =
        disk.submit(Callable { DocCore.findPlace(read(), contentKey, name.toByteArray()) }).get()
            ?.let { String(it, Charsets.UTF_8) }.orEmpty()

    fun remember(contentKey: ByteArray, name: String, place: String) = disk.execute {
        val seconds = System.currentTimeMillis() / 1000
        DocCore.withPlace(read(), contentKey, name.toByteArray(), place.toByteArray(), seconds)?.let(::write)
    }

    /** Forgets every place; [done] hears on this class's thread whether none is left. */
    fun clear(done: (Boolean) -> Unit) = disk.execute {
        file.delete()
        done(!file.exists())
    }

    // A missing, damaged or locked file is no places, never an error.
    private fun read(): ByteArray = try {
        file.inputStream().use { DocumentReader.readLimited(it, MAX_FILE_BYTES) }
    } catch (error: IOException) {
        ByteArray(0)
    } catch (error: DocumentReader.TooLargeException) {
        ByteArray(0)
    }

    // Beside the old file, then in its place, so a stop halfway keeps the old one.
    private fun write(store: ByteArray) {
        val beside = File(file.path + ".new")
        try {
            beside.writeBytes(store)
            if (!beside.renameTo(file)) beside.delete()
        } catch (error: IOException) {
            beside.delete()
        }
    }

    private companion object {
        /** The core reads no more (places::kMaximumFileBytes). */
        const val MAX_FILE_BYTES = 256L * 1024
        val disk: ExecutorService = Executors.newSingleThreadExecutor()
    }
}
