package assignmentfop;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.Base64;
import java.util.Locale;
import java.util.StringJoiner;

/** Builds one offline dashboard. Only parsed report fields enter the document. */
final class Dashboard {
    private Dashboard() {}

    static void write(Path output, Path input) throws IOException {
        if (!output.toString().toLowerCase(Locale.ROOT).endsWith(".html")) {
            throw new IOException("Choose an output filename ending in .html.");
        }
        String data = "";
        if (input != null) {
            LogAnalysis.Details details = new LogAnalysis.Details();
            LogAnalysis.read(input, details);
            if (details.recognized == 0) throw new IOException("No supported Slurm records found.");
            data = "<script type=\"application/json\" id=\"snapshot\">"
                    + snapshot(input.getFileName().toString(), details) + "</script>";
        }

        String font = Base64.getEncoder().encodeToString(asset("fonts/inter-latin.woff2"));
        String styles = text("style.css").replace("fonts/inter-latin.woff2", "data:font/woff2;base64," + font);
        String script = text("analyzer.js") + "\n" + text("charts.js") + "\n" + text("app.js");
        String html = text("index.html")
                .replace("script-src 'self'", "script-src 'sha256-" + digest(script) + "'")
                .replace("<link rel=\"stylesheet\" href=\"style.css\">", "<style>" + styles + "</style>")
                .replace("<script src=\"charts.js\"></script>", "")
                .replace("<script src=\"app.js\"></script>", "")
                .replace("<script src=\"analyzer.js\"></script>", data + "<script>" + script + "</script>");
        Files.writeString(output, html + "\n<!--\n" + text("fonts/Inter-OFL.txt") + "\n-->\n",
                StandardOpenOption.CREATE_NEW);
    }

    private static byte[] asset(String name) throws IOException {
        try (InputStream resource = Dashboard.class.getResourceAsStream("/web/" + name)) {
            if (resource != null) return resource.readAllBytes();
        }
        // Development builds can run from the project root without copying assets.
        return Files.readAllBytes(Path.of("web", name));
    }

    private static String text(String name) throws IOException {
        return new String(asset(name), StandardCharsets.UTF_8).replace("\r\n", "\n");
    }

    private static String digest(String script) {
        try {
            byte[] bytes = MessageDigest.getInstance("SHA-256").digest(script.getBytes(StandardCharsets.UTF_8));
            return Base64.getEncoder().encodeToString(bytes);
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException(impossible);
        }
    }

    private static String millis(LocalDateTime time) {
        return time == null ? "null" : Long.toString(time.toInstant(ZoneOffset.UTC).toEpochMilli());
    }

    // Prevent log values from terminating the non-executable JSON script element.
    private static String quote(String value) {
        if (value == null) return "null";
        StringBuilder json = new StringBuilder("\"");
        for (int i = 0; i < value.length(); i++) {
            char c = value.charAt(i);
            if (c == '"' || c == '\\') json.append('\\').append(c);
            else if (c < 32 || c == '<' || c == '>' || c == '&') json.append(String.format("\\u%04x", (int) c));
            else json.append(c);
        }
        return json.append('"').toString();
    }

    private static String snapshot(String name, LogAnalysis.Details details) {
        StringJoiner jobs = new StringJoiner(",", "[", "]");
        for (LogAnalysis.Job job : details.jobs) {
            String runtime = job.start() == null || job.end() == null ? "null"
                    : Long.toString(Duration.between(job.start(), job.end()).toMillis());
            jobs.add("[" + quote(job.id()) + "," + quote(job.partition()) + "," + millis(job.start())
                    + "," + millis(job.end()) + "," + runtime + "]");
        }
        StringJoiner attributes = new StringJoiner(",", "[", "]");
        for (LogAnalysis.Attribute attribute : details.attributes) {
            attributes.add("[" + quote(attribute.group()) + "," + millis(attribute.time()) + ","
                    + quote(attribute.value()) + "]");
        }
        return "{\"name\":" + quote(name) + ",\"lines\":" + details.lines + ",\"recognized\":" + details.recognized
                + ",\"undated\":" + details.undated + ",\"jobs\":" + jobs + ",\"attributes\":" + attributes + "}";
    }
}
