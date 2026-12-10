# NodeLLM Ollama (local)

A dependency-free HTTP server: `POST /chat` streams the model's answer as Server-Sent Events. Runs fully local on [Ollama](https://ollama.com) — no API key, no cloud account.

```bash
ollama pull llama3.2   # download the default model (Ollama must be running)
npm install
cp .env.example .env
npm start

curl -N -X POST localhost:3000/chat \
  -H 'Content-Type: application/json' \
  -d '{"message":"Tell me a joke"}'
```

Switch models with `NODELLM_MODEL` in `.env` (run `ollama pull <model>` first). Switch providers the same way as any other template — set `NODELLM_PROVIDER` and its API key.

Docs: https://nodellm.dev/core-features/streaming.html
