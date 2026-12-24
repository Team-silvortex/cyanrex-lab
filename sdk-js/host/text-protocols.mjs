// Protocol codecs know only one turn of text. No transports, credentials, tools or ambient state.
const budget = 1024;
const user = content => ({ role: "user", content });
const at = (base, path) => base.replace(/\/$/, "") + path;
const bearer = key => ({ authorization: "Bearer " + key });

function check(condition) {
  if (!condition) throw new Error("bad-response");
}
function only(list) {
  check(Array.isArray(list) && list.length === 1);
  return list[0];
}
function textParts(list, type) {
  check(Array.isArray(list) && list.length > 0);
  return list.map(part => {
    check(part.type === type && typeof part.text === "string");
    return part.text;
  }).join("");
}

const responses = {
  url: base => at(base, "/responses"),
  auth: bearer,
  encode: (model, instruction, input) => ({
    model, instructions: instruction, input, store: false, max_output_tokens: budget,
  }),
  decode(reply) {
    check(reply.status === "completed" && reply.error == null && !reply.incomplete_details && Array.isArray(reply.output));
    const items = reply.output.filter(item => item.type !== "reasoning");
    const message = only(items);
    check(message.type === "message" && message.role === "assistant"
      && (message.status === undefined || message.status === "completed"));
    return textParts(message.content, "output_text");
  },
};

const chat = {
  url: base => at(base, "/chat/completions"),
  auth: bearer,
  encode: (model, instruction, text) => ({
    model, messages: [{ role: "system", content: instruction }, user(text)], stream: false, max_completion_tokens: budget,
  }),
  decode(reply) {
    const { finish_reason, message } = only(reply.choices);
    check(finish_reason === "stop" && message.role === "assistant" && message.refusal == null
      && message.function_call == null && message.tool_calls == null);
    return message.content;
  },
};

const messages = {
  url: base => at(base, /\/v1\/?$/.test(base) ? "/messages" : "/v1/messages"),
  headers: { "anthropic-version": "2023-06-01" },
  auth: key => ({ "x-api-key": key }),
  encode: (model, system, text) => ({ model, system, messages: [user(text)], max_tokens: budget }),
  decode(reply) {
    check(reply.role === "assistant" && reply.stop_reason === "end_turn");
    return textParts(reply.content, "text");
  },
};

const generateContent = {
  url(base, model) {
    const id = model.replace(/^models\//, "");
    // This protocol includes the model in the path. It must be exactly one path segment.
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(id)) throw new Error("bad-profile");
    return at(base, "/models/" + id + ":generateContent");
  },
  auth: key => ({ "x-goog-api-key": key }),
  encode: (_model, instruction, text) => ({
    systemInstruction: { parts: [{ text: instruction }] },
    contents: [{ role: "user", parts: [{ text }] }],
    generationConfig: { maxOutputTokens: budget },
  }),
  decode(reply) {
    const candidate = only(reply.candidates);
    check(candidate.finishReason === "STOP" && candidate.content.role === "model"
      && Array.isArray(candidate.content.parts) && !reply.promptFeedback?.blockReason);
    return candidate.content.parts.map(part => {
      check(typeof part.text === "string" && !Object.hasOwn(part, "functionCall")
        && !Object.hasOwn(part, "executableCode") && !Object.hasOwn(part, "codeExecutionResult"));
      return part.thought === true ? "" : part.text;
    }).join("");
  },
};

// A fixed text contract for an operator-owned adapter. Profiles cannot supply executable codecs.
const custom = {
  url: base => base,
  auth: bearer,
  encode: (model, instruction, text) => ({ model, instruction, text, max_output_tokens: budget }),
  decode(reply) {
    check(Object.keys(reply).length === 1 && Object.hasOwn(reply, "text"));
    return reply.text;
  },
};

export const protocols = Object.freeze({
  openai_responses: responses,
  openai_chat_completions: chat,
  anthropic_messages: messages,
  gemini_generate_content: generateContent,
  custom,
});
