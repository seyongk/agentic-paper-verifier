# Reads the test results in DIR/text/*.txt with statcheck and writes DIR/statcheck.csv.
# Rscript scripts/eval/statcheck.R DIR   (R package statcheck 1.6.1; see printed-results.mjs)
suppressMessages(library(statcheck))
dir <- commandArgs(TRUE)[1]
files <- list.files(file.path(dir, "text"), pattern = "txt$", full.names = TRUE)
texts <- sapply(files, function(f) paste(readLines(f, warn = FALSE, encoding = "UTF-8"), collapse = " "))
names(texts) <- sub(".txt$", "", basename(files))
found <- as.data.frame(statcheck(texts, messages = FALSE, OneTailedTxt = TRUE))
write.csv(data.frame(paper = found$source, value = found$test_value, flagged = found$error), file.path(dir, "statcheck.csv"), row.names = FALSE, quote = FALSE)
cat(nrow(found), "results in", length(unique(found$source)), "papers; flagged", sum(found$error), "\n")
