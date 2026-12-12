"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, MessageCircle, Minus, Send } from "lucide-react";
import { HOSPITAL_CITIES, HOSPITAL_DIRECTORY } from "@/lib/hospital-directory";

export type LumiTabId = "passport" | "bids" | "care" | "consent" | "surgeon";

interface LumiAction {
  label: string;
  tab: LumiTabId;
}

interface LumiMessage {
  id: string;
  role: "lumi" | "patient";
  text: string;
  suggestions?: string[];
  actions?: LumiAction[];
}

interface LumiChatbotProps {
  hasCase: boolean;
  onNavigate: (tab: LumiTabId) => void;
}

const INITIAL_MESSAGE: LumiMessage = {
  id: "welcome",
  role: "lumi",
  text: "Hi, I'm Lumi. I can help with LuminBridge, hospital quotes, and next steps. I can't give medical advice.",
  suggestions: [
    "How do I contact a hospital about pricing?",
    "What does Price Lock mean?",
    "How do I contact a hospital?",
  ],
};

const CLINICAL_ADVICE_PATTERN =
  /\b(diagnos(?:e|is|tic)|prescrib(?:e|ing|tion)|dosage|dose|which (?:medicine|medication|surgery|treatment)|what (?:treatment|surgery|operation) (?:should i|do i need|is right for me)|should i (?:have|undergo|choose|take|stop|change)|can i (?:take|stop|change|continue)|what (?:medicine|medication|drug)|is (?:this|it) (?:normal|serious)|is it (?:safe|okay) to (?:take|stop|change)|could (?:this|i) have|medical advice)\b/i;
const SYMPTOM_ADVICE_PATTERN =
  /\b(?:i (?:have|feel|am experiencing)|my (?:pain|wound|medication|symptoms?)|what should i do about|is my|does my)\b.*\b(?:pain|fever|swelling|wound|bleeding|symptom|medication|side effect|breath|infection|dizz(?:y|iness)|nausea|rash)\b/i;

function replyFor(question: string): Omit<LumiMessage, "id" | "role"> {
  const normalized = question.trim().toLocaleLowerCase();

  if (
    /\b(emergency|urgent|911|999|112|chest pain|shortness of breath|severe pain|trouble breathing|difficulty breathing|uncontrolled bleeding)\b/i.test(
      normalized
    )
  ) {
    return {
      text: "If you may be facing an emergency, call your local emergency services now (for example 911, 999, or 112). Don’t wait for a reply here. For other medical concerns, contact your treating doctor.",
      actions: [{ label: "Open Care Loop", tab: "care" }],
    };
  }

  if (
    /\b(?:log|record|track|enter|submit)\b.*\b(?:pain|symptom|recovery|side effect|medication|wound)\b/i.test(
      normalized
    )
  ) {
    return {
      text: "You can record pain, wound changes, medicines, symptoms, mobility, and recovery progress in Care Loop. Use the warning-sign options to flag a check-in for your care team.",
      actions: [{ label: "Open Care Loop", tab: "care" }],
    };
  }

  if (
    CLINICAL_ADVICE_PATTERN.test(question) ||
    SYMPTOM_ADVICE_PATTERN.test(question)
  ) {
    return {
      text: "I can’t assess symptoms or advise on diagnoses, medicines, or treatment. Please ask your qualified doctor. If you think it’s an emergency, call local emergency services now.",
      actions: [{ label: "Open Care Loop", tab: "care" }],
    };
  }

  if (
    /\b(request|requesting|get|ask for)\b.*\b(quote|quotation)\b/i.test(
      normalized
    )
  ) {
    return {
      text: "In Hospital Discovery, select a hospital and choose Request Hospital. This records a quote inquiry using your Case Passport treatment details. The hospital receives the request when its connection is active. Confirmed prices are shown in INR and USD.",
      actions: [{ label: "Compare hospitals", tab: "bids" }],
    };
  }

  if (/\bprice lock\b/i.test(normalized)) {
    return {
      text: "Price Lock holds a hospital's confirmed quote after clinician review. The $450 USD platform fee is paid first. Hospital charges are separate, routed in INR through Razorpay Route when enabled, and must settle before requesting an appointment.",
      actions: [{ label: "Compare hospitals", tab: "bids" }],
    };
  }

  if (/\b(price|cost|fee|quote|quotation|price lock|charge|inr|usd|usa)\b/i.test(normalized)) {
    return {
      text: "Treatment prices shown in Hospital Discovery are indicative market ranges until a hospital confirms a quote. The $450 USD platform fee is separate; hospital charges are paid in INR through Razorpay Route when enabled.",
      actions: [{ label: "Compare hospitals", tab: "bids" }],
    };
  }

  if (/\b(doctor|surgeon|consult|appointment|contact|message)\b/i.test(normalized)) {
    return {
      text: "Hospital consultation becomes available after a confirmed quote is Price-Locked, the platform fee is paid, and you grant the required consent. A hospital connection must also be active.",
      actions: [
        { label: "Compare hospitals", tab: "bids" },
        { label: "Review consent", tab: "consent" },
      ],
    };
  }

  if (/\b(hospital|hospitals|city|cities|specialt|availability|available)\b/i.test(normalized)) {
    const city = HOSPITAL_CITIES.find(
      (item) =>
        item !== "All cities" &&
        normalized.includes(item.toLocaleLowerCase())
    );
    const matches = HOSPITAL_DIRECTORY.filter(
      (hospital) => !city || hospital.city === city
    );
    const names = matches
      .slice(0, 4)
      .map((hospital) => hospital.name)
      .filter((name, index, list) => list.indexOf(name) === index);
    const cityText = city ? ` in ${city}` : "";
    return {
      text: `The directory includes ${names.join(", ")}${matches.length > names.length ? ", and more" : ""}${cityText}. A listing does not confirm treatment availability. Use Request Hospital to record an inquiry using your Case Passport details and ask for a quote.`,
      actions: [{ label: "Browse hospitals", tab: "bids" }],
    };
  }

  if (/\b(process|steps|start|begin|passport|case|treatment)\b/i.test(normalized)) {
    return {
      text: "Start with your Case Passport, then compare hospitals and use Request Hospital to ask about your case. After hospital confirmation and clinician review, you can Price-Lock the quote. Consultation follows payment and your consent.",
      actions: [
        { label: "Open Case Passport", tab: "passport" },
        { label: "Compare hospitals", tab: "bids" },
      ],
    };
  }

  if (/\b(consent|privacy|share|access|permission)\b/i.test(normalized)) {
    return {
      text: "You can review and turn off case access in Consent Vault. Choose only the permissions you want to grant.",
      actions: [{ label: "Open Consent Vault", tab: "consent" }],
    };
  }

  if (/\b(recovery|care loop|reminder|follow-up|follow up|post[- ]?op)\b/i.test(normalized)) {
    return {
      text: "Care Loop keeps recovery check-ins, warning signs, reminders, and follow-ups together. It doesn’t diagnose or replace your doctor’s care.",
      actions: [{ label: "Open Care Loop", tab: "care" }],
    };
  }

  return {
    text: "I can help with Case Passport, hospitals, quotes, Price Lock, consultations, consent, and Care Loop. For medical advice, please speak with a qualified doctor.",
    actions: [
      { label: "Case Passport", tab: "passport" },
      { label: "Hospital Discovery", tab: "bids" },
      { label: "Care Loop", tab: "care" },
    ],
  };
}

export function LumiChatbot({ hasCase, onNavigate }: LumiChatbotProps) {
  const [expanded, setExpanded] = useState(false);
  const [draft, setDraft] = useState("");
  const [messages, setMessages] = useState<LumiMessage[]>([INITIAL_MESSAGE]);
  const messageEndRef = useRef<HTMLDivElement>(null);
  const messageSequence = useRef(0);

  useEffect(() => {
    if (expanded) messageEndRef.current?.scrollIntoView({ block: "end" });
  }, [expanded, messages]);

  const sendMessage = (value: string) => {
    const question = value.trim();
    if (!question) return;

    const answer = replyFor(question);
    messageSequence.current += 1;
    const messageId = `message-${messageSequence.current}`;
    setMessages((current) => [
      ...current,
      { id: `${messageId}-patient`, role: "patient", text: question },
      { id: `${messageId}-lumi`, role: "lumi", ...answer },
    ]);
    setDraft("");
  };

  const navigate = (tab: LumiTabId) => {
    if (!hasCase && tab !== "passport") {
      messageSequence.current += 1;
      setMessages((current) => [
        ...current,
        {
          id: `message-${messageSequence.current}`,
          role: "lumi",
          text: "Create your Case Passport first. After that, compare hospitals and use Request Hospital to ask about your case.",
          actions: [{ label: "Open Case Passport", tab: "passport" }],
        },
      ]);
      return;
    }
    onNavigate(tab);
    setExpanded(false);
  };

  return (
    <div className="lb-lumi">
      {expanded && (
        <section
          className="lb-lumi-panel"
          aria-label="Lumi platform guide"
          aria-describedby="lb-lumi-description"
        >
          <header className="lb-lumi-header">
            <span className="lb-lumi-avatar" aria-hidden="true">
              L<span />
            </span>
            <div className="lb-lumi-title">
              <strong>Lumi</strong>
              <span>Patient guide</span>
            </div>
            <button
              type="button"
              onClick={() => setExpanded(false)}
              className="lb-lumi-minimize"
              aria-label="Minimize Lumi"
              title="Minimize"
            >
              <Minus aria-hidden="true" />
            </button>
          </header>

          <p id="lb-lumi-description" className="lb-lumi-safety-note">
            Platform guidance only. For medical advice, ask your doctor.
          </p>

          <div className="lb-lumi-messages" role="log" aria-live="polite">
            {messages.map((message) => (
              <article
                key={message.id}
                className={`lb-lumi-message is-${message.role}`}
              >
                {message.role === "lumi" && (
                  <span className="lb-lumi-message-avatar" aria-hidden="true">
                    L
                  </span>
                )}
                <div className="lb-lumi-bubble">
                  <p>{message.text}</p>
                  {message.suggestions && (
                    <div className="lb-lumi-suggestions">
                      {message.suggestions.map((suggestion) => (
                        <button
                          key={suggestion}
                          type="button"
                          onClick={() => sendMessage(suggestion)}
                        >
                          {suggestion}
                        </button>
                      ))}
                    </div>
                  )}
                  {message.actions && (
                    <div className="lb-lumi-actions">
                      {message.actions.map((action) => (
                        <button
                          key={action.tab}
                          type="button"
                          onClick={() => navigate(action.tab)}
                        >
                          {action.label}
                          <ArrowRight aria-hidden="true" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </article>
            ))}
            <div ref={messageEndRef} />
          </div>

          <form
            className="lb-lumi-compose"
            onSubmit={(event) => {
              event.preventDefault();
              sendMessage(draft);
            }}
          >
            <label className="sr-only" htmlFor="lb-lumi-input">
              Ask Lumi about LuminBridge
            </label>
            <input
              id="lb-lumi-input"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              maxLength={500}
              placeholder="Ask a platform question"
            />
            <button
              type="submit"
              disabled={!draft.trim()}
              aria-label="Send message"
            >
              <Send aria-hidden="true" />
            </button>
          </form>
        </section>
      )}

      <button
        type="button"
        className={`lb-lumi-launcher ${expanded ? "is-hidden" : ""}`}
        onClick={() => setExpanded(true)}
        aria-label="Expand Lumi platform guide"
        aria-expanded={expanded}
      >
        <span className="lb-lumi-avatar" aria-hidden="true">
          L<span />
        </span>
        <span className="lb-lumi-launcher-label">Ask Lumi</span>
        <MessageCircle aria-hidden="true" className="lb-lumi-launcher-icon" />
      </button>
    </div>
  );
}
