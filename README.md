# OnYourDevice

Run AI models locally in your browser with WebGPU. Zero installation, instant AI chat.

## What I've proven so far

The goal: a private ChatGPT that runs on the laptop you already own. Nothing leaves the device, and nobody else has a copy of your chats.

- **A 27B-class model fits in under 9 GB and still gets everything right.** Inkling 2 Mini (2-bit GSQ IQ2_S build, 8.98 GB file, about 8.8 GB peak GPU memory) scored 20 of 20 on our quiz of math, logic, facts, strict formats, small code, reading and translation, at 38.5 tokens a second. That's small enough for the GPU budget of a 16 GB Mac. Measured on a 24 GB Apple Silicon Mac.
- **Real runs beat paper picks.** On paper we ruled Inkling out and picked Bonsai 2.5 27B. Run side by side, Inkling won: 20 of 20 and 65% faster (38.5 vs 23.3 tokens a second). Bonsai got 18 of 20.
- **Free memory decides, not total RAM.** A busy 24 GB Mac had about 9 GB free. So the Mac launcher checks free memory before it loads a model and unloads it when memory runs low.
- **The browser app works today** on WebGPU (this repo, `main`), with an optional local engine through Ollama for bigger models, a `/bench` page that reports your device's real speed, and an agent mode that asks before every tool call.
- **Next: a local agent harness** for everyday jobs and coding on the Mac, built on pi and OpenClaw with our own permission layer. Work in progress on the `claude/local-agent-week1` branch.

Caveats, stated plainly: a 20-question quiz is small (one question is 5 points), and the tool-calling eval (30 everyday tasks) is written but not yet run on a Mac.

## Features

- 🚀 **Local execution**: Runs entirely in your browser using WebGPU
- 🔒 **Privacy-first**: No data sent to servers, everything stays on your device
- ⚡ **Fast**: Hardware-accelerated inference with WebGPU
- 💬 **Chat interface**: Simple, intuitive chat UI
- 🧠 **Thinking mode**: See the model's reasoning process

## Requirements

- Modern browser with WebGPU support (Chrome 113+, Edge 113+)
- Decent GPU (integrated or dedicated)
- At least 4GB RAM

## Getting Started

### Install dependencies

```bash
npm install
```

### Run development server

```bash
npm run dev
```

Open [http://localhost:10000](http://localhost:10000) in your browser.

### Build for production

```bash
npm run build
```

## How it Works

This project uses:

- **Next.js 15** - React framework
- **Transformers.js** - Run ML models in the browser
- **ONNX Runtime Web** - Optimized model inference
- **WebGPU** - Hardware-accelerated computation
- **Qwen3-0.6B-ONNX** - Small but capable language model

The model is loaded directly in the browser via a Web Worker, keeping the main thread responsive. All inference happens locally on your device.

## Browser Support

WebGPU is required and currently supported in:

- Chrome/Edge 113+ (Windows, macOS, Linux)
- Chrome/Edge 121+ (ChromeOS, Android)

Safari support is in development.

## License

MIT

## Credits & Acknowledgements

The full list of code, models and design sources, with their licenses, is in [CREDITS.md](CREDITS.md).

This project builds on the incredible work of the WebML community:

### Core Technologies

- **[Transformers.js](https://github.com/xenova/transformers.js)** by [Xenova](https://github.com/xenova) - The library that makes running ML models in the browser possible. Transformers.js provides a JavaScript implementation of the Hugging Face Transformers API.

- **[ONNX Community Models](https://huggingface.co/onnx-community)** - Optimized ONNX versions of popular models for web deployment

- **[WebML Community](https://huggingface.co/webml-community)** - Community-contributed web-optimized models and demos

### Model

- **[Qwen3-0.6B-ONNX](https://huggingface.co/onnx-community/Qwen3-0.6B-ONNX)** - Quantized ONNX version of Alibaba's Qwen3-0.6B model

### Original Implementation

- Based on [qwen-web](https://github.com/sdan/qwen-web) by [sdan](https://github.com/sdan)

### Resources

- [Xenova's GitHub](https://github.com/xenova) - More WebML projects and examples
- [WebML Community Spaces](https://huggingface.co/webml-community/spaces) - Demo applications
- [Transformers.js Documentation](https://huggingface.co/docs/transformers.js)

