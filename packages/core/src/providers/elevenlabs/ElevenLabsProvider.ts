import { Provider, ChatRequest, ChatResponse, SpeechRequest, SpeechResponse } from "../Provider.js";
import { BaseProvider } from "../BaseProvider.js";
import { DEFAULT_ELEVENLABS_BASE_URL } from "../../constants.js";
import { DEFAULT_ELEVENLABS_SPEECH_MODEL, ElevenLabsSpeech } from "./Speech.js";

export interface ElevenLabsProviderOptions {
  apiKey: string;
  /** https://api.elevenlabs.io by default; regional hosts work too */
  baseUrl?: string;
}

/** ElevenLabs: text to speech with speak(). It has no chat, so chat throws UnsupportedFeatureError. */
export class ElevenLabsProvider extends BaseProvider implements Provider {
  private readonly baseUrl: string;
  private readonly speechHandler: ElevenLabsSpeech;

  public readonly singleCallSpeech = true;

  public capabilities = {
    ...this.defaultCapabilities(),
    supportsSpeech: (model: string) => /^eleven_/.test(model)
  };

  constructor(private readonly options: ElevenLabsProviderOptions) {
    super();
    this.baseUrl = options.baseUrl ?? DEFAULT_ELEVENLABS_BASE_URL;
    this.speechHandler = new ElevenLabsSpeech(this.baseUrl, options.apiKey);
  }

  public get id(): string {
    return "elevenlabs";
  }

  public apiBase(): string {
    return this.baseUrl;
  }

  public headers(): Record<string, string> {
    return { "xi-api-key": this.options.apiKey, "Content-Type": "application/json" };
  }

  protected providerName(): string {
    return "ElevenLabs";
  }

  public override defaultModel(_feature?: string): string {
    return DEFAULT_ELEVENLABS_SPEECH_MODEL;
  }

  async chat(_request: ChatRequest): Promise<ChatResponse> {
    this.throwUnsupportedError("chat (elevenlabs supports speak)");
  }

  async speak(request: SpeechRequest): Promise<SpeechResponse> {
    const model = request.model ?? DEFAULT_ELEVENLABS_SPEECH_MODEL;
    return this.speechHandler.execute({ ...request, model });
  }
}
