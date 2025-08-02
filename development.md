Discord AI “YapAi” Bot MVP

1. Overview

YapAi is a lightweight Discord bot that leverages Google’s Gemini 1.5 Flash LLM to craft contextual replies. Users simply reply to any message with /yap (or type /yap on their own message), and YapAi returns an AI-generated response, either to the replied-to message or based on the user’s provided text.

Primary Objectives:

Seamless slash-command UX

Automatic detection of replied message or standalone input

Clean prompts to the LLM and concise in-channel replies

Robust error handling with minimal setup

2. Core Functionality

Slash Command: /yap

When used as a reply: reads the target message’s content and context.

When used standalone: reads the user’s current message input.

Responds in-thread to maintain conversation flow.

Message Retrieval

Fetches interaction.targetMessage if present.

Falls back to the user’s slash-command text if not a reply.

LLM Request

Constructs a prompt with a brief system instruction and user content.

Sends to OpenAI’s chat completion endpoint.

Reply Posting

Edits the initial deferred reply with the AI-generated content.

Replies publicly so all participants see the answer.

Error & Rate-Limit Handling

Ephemeral messages for missing context or invalid usage.

Graceful messages on API errors or rate limits.

3. User Stories

Role

Scenario

Expected Result

Member

Replies to a message and runs /yap

Bot replies under that message with AI-generated text.

Member

Runs /yap without replying

Bot replies ephemerally: “Please reply or include text.”

Admin

Sets DISCORD_TOKEN, CLIENT_ID, GEMINI_API_KEY

Bot starts up and registers slash command successfully.

Bot Owner

Hitting OpenAI limit

Bot responds: “API limit reached, try again later.”

4. Tech Stack & Configuration

Runtime: Node.js v18+

Discord Library: discord.js v14

LLM Integration: Gemini 1.5 Flash via Google API

Environment: .env file for secrets


.env Example:

DISCORD_TOKEN=YOUR_DISCORD_BOT_TOKEN
CLIENT_ID=YOUR_DISCORD_APP_CLIENT_ID
GEMINI_API_KEY=YOUR_GOOGLE_CLOUD_API_KEY
```ini
DISCORD_TOKEN=YOUR_DISCORD_BOT_TOKEN
CLIENT_ID=YOUR_DISCORD_APP_CLIENT_ID
OPENAI_API_KEY=YOUR_OPENAI_API_KEY

5. Architecture & Data Flow
flowchart LR
    UserInput[/User triggers `/yap`/]
    UserInput --> DiscordAPI
    DiscordAPI --> BotProcess[Bot: parse interaction]
    BotProcess -->|fetch message| DiscordAPI
    BotProcess -->|prepare payload| LLM[Gemini 1.5 Flash API]
    LLM --> BotProcess
    BotProcess -->|edit deferred reply| DiscordAPI