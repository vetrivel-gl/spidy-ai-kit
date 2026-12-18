#!/usr/bin/env node
/**
 * Claude Code / VS Code Copilot — Stop
 * Append parent-turn tokens to the shared log (.cursor/token-usage/log.jsonl).
 *
 * Prefer usage on the hook payload when present; else:
 *  1) transcript_path JSONL usage objects (Claude)
 *  2) VS Code chatSessions JSONL (promptTokens / completionTokens) — Copilot
 *  3) Copilot Agent Debug Log main.jsonl (llm_request) — optional fallback
 */
import {
  appendLog,
  extractTokens,
  extractTokensFromCopilotChatSession,
  extractTokensFromCopilotDebugLog,
  extractTokensFromTranscript,
  resolveCopilotChatSessionPath,
  resolveCopilotDebugLogPath,
  readCurrent,
  readStdinJson,
  writeLastTurn,
  writeStdoutJson
} from './token-usage-lib.mjs';

try {
  const payload = readStdinJson();
  const current = readCurrent();
  const sinceIso = current?.stamped_at || null;
  const transcriptPath = payload.transcript_path || current?.transcript_path || null;

  let tokens = extractTokens(payload);
  let model = payload.model || payload.model_id || payload.resolvedModel || null;
  let tokenSource = tokens ? 'hook-payload' : null;
  let omitReason = null;

  if (!tokens && transcriptPath) {
    const fromTx = extractTokensFromTranscript(transcriptPath, { sinceIso });
    if (fromTx) {
      tokens = {
        input_tokens: fromTx.input_tokens,
        output_tokens: fromTx.output_tokens,
        cache_read_tokens: fromTx.cache_read_tokens,
        cache_write_tokens: fromTx.cache_write_tokens,
        total_tokens: fromTx.total_tokens
      };
      if (fromTx.subagent_total_tokens !== null && fromTx.subagent_total_tokens !== undefined) {
        tokens.subagent_input_tokens = fromTx.subagent_input_tokens;
        tokens.subagent_output_tokens = fromTx.subagent_output_tokens;
        tokens.subagent_total_tokens = fromTx.subagent_total_tokens;
      }
      if (fromTx.model) ({ model } = fromTx);
      tokenSource = 'transcript';
    }
  }

  // Copilot: VS Code chatSessions CRDT (reliable promptTokens/completionTokens)
  if (!tokens && transcriptPath) {
    const sessionPath = resolveCopilotChatSessionPath(transcriptPath);
    const fromSession = extractTokensFromCopilotChatSession(sessionPath, { sinceIso });
    if (fromSession) {
      tokens = {
        input_tokens: fromSession.input_tokens,
        output_tokens: fromSession.output_tokens,
        cache_read_tokens: fromSession.cache_read_tokens,
        cache_write_tokens: fromSession.cache_write_tokens,
        total_tokens: fromSession.total_tokens
      };
      if (fromSession.model) ({ model } = fromSession);
      tokenSource = 'copilot-chat-session';
    }
  }

  // Copilot: Agent Debug file log (often empty even when setting is ON)
  if (!tokens && transcriptPath) {
    const debugPath = resolveCopilotDebugLogPath(transcriptPath);
    const fromDbg = extractTokensFromCopilotDebugLog(debugPath, { sinceIso });
    if (fromDbg) {
      tokens = {
        input_tokens: fromDbg.input_tokens,
        output_tokens: fromDbg.output_tokens,
        cache_read_tokens: fromDbg.cache_read_tokens,
        cache_write_tokens: fromDbg.cache_write_tokens,
        total_tokens: fromDbg.total_tokens
      };
      if (fromDbg.model) ({ model } = fromDbg);
      tokenSource = 'copilot-debug-log';
    } else if (resolveCopilotChatSessionPath(transcriptPath)) {
      omitReason =
        'copilot_chat_session_missing_promptTokens — open a new Copilot Agent chat and re-run; confirm workspace hooks are enabled';
    } else if (debugPath) {
      omitReason =
        'copilot_debug_log_empty_or_missing_llm_request — enable github.copilot.chat.agentDebugLog.fileLogging.enabled, Reload Window, new chat';
    } else if (transcriptPath) {
      omitReason = 'transcript_has_no_usage_fields';
    }
  }

  if (!tokens && !omitReason) {
    omitReason = 'no_usage_on_payload_or_transcript';
  }

  const entry = {
    ts: new Date().toISOString(),
    command: current?.command || null,
    conversation_id: payload.session_id || current?.conversation_id || payload.conversation_id || null,
    generation_id: payload.generation_id || null,
    model,
    status: payload.stop_hook_active ? 'continued' : 'completed',
    loop_count: null,
    source: 'claude-or-copilot-hook-stop',
    token_source: tokenSource,
    tokens_present: Boolean(tokens),
    omit_reason: tokens ? null : omitReason,
    transcript_path: transcriptPath || null
  };
  if (tokens) Object.assign(entry, tokens);

  appendLog(entry);
  writeLastTurn(entry);
} catch {
  // fail open
}

writeStdoutJson({});
