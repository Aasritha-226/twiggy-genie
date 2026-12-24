
import "dotenv/config";
import { generateText } from "ai";
import { google } from "@ai-sdk/google";

async function main() {

    if (!process.env.GOOGLE_GENERATIVE_AI_API_KEY) {
        throw new Error("Gemini API key is missing");
    }

    const model =
        process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

    const result = await generateText({
        model: google(model),
        prompt:
            "Reply with exactly: Twiggy Genie AI is ready.",
    });

    console.log("Model:", model);
    console.log("Response:", result.text);
    console.log("Token usage:", result.usage);
}

main().catch(error => {
    console.error(
        "Gemini connection failed:",
        error instanceof Error
            ? error.message
            : "Unknown error"
    );

    process.exitCode = 1;
});
