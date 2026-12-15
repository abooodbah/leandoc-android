package io.github.abooodbah.leandoc

import java.io.File
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The budgets job in ci.yml compares a pull request with the branch it
 * merges into. Run by hand with a base, it compares the ref of the run with
 * that base the same way, for example a release tag with the one before it.
 * Read as text: the job runs on GitHub's emulators, so this is the check a
 * pull request can make.
 */
class BudgetsWorkflowTest {
    private val workflow = File("../.github/workflows/ci.yml").readText()

    private val job: String
        get() = workflow.substringAfter("\n  measure:\n").substringBefore("\n  screenshots:\n")

    private fun step(name: String): String {
        val start = job.indexOf("      - name: $name")
        assertTrue("a step named $name", start >= 0)
        val end = job.indexOf("\n      - name:", start + 1).takeIf { it > 0 } ?: job.length
        return job.substring(start, end)
    }

    @Test
    fun aRunByHandTakesABase() {
        val dispatch = workflow.substringAfter("\n  workflow_dispatch:\n").substringBefore("\npermissions:")
        assertTrue(dispatch, Regex("""^    inputs:\n      base:\n""", RegexOption.MULTILINE).containsMatchIn(dispatch))
        assertTrue(dispatch, dispatch.contains("required: false"))
    }

    @Test
    fun theBudgetsRunForAPullRequestOrARunByHandWithABase() {
        assertTrue(
            job,
            job.contains("    if: github.event_name == 'pull_request' || (github.event_name == 'workflow_dispatch' && inputs.base != '')\n"),
        )
    }

    // A ref typed into the form reaches the shell through the environment,
    // never pasted into the script.
    @Test
    fun theBaseIsBuiltFromTheEnvironment() {
        val base = step("Build the base")
        assertTrue(base, base.contains("BASE: \${{ github.event_name == 'pull_request' && format('origin/{0}', github.base_ref) || inputs.base }}"))
        assertTrue(base, base.contains("git worktree add ../base \"\$BASE\""))
        assertFalse(job, Regex("""run:[^\n]*\$\{\{ inputs\.""").containsMatchIn(job))
        assertFalse(job, Regex("""^\s+[^\n#]*git[^\n]*\$\{\{ inputs\.""", RegexOption.MULTILINE).containsMatchIn(job))
    }

    @Test
    fun bothBuildsGiveTheirBundleSize() {
        assertTrue(step("Build this branch").contains("bundleRelease"))
        assertTrue(step("Build the base").contains("bundleRelease"))
        val summary = step("Summary")
        assertTrue(summary, summary.contains("measure/base.aab") && summary.contains("measure/branch.aab"))
    }
}
