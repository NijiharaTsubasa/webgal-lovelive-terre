import { hasExtendedStageFeatures } from '@/utils/projectEngine';
import { commandType } from 'webgal-parser/src/interface/sceneInterface';
import { extendedStageCommands } from './commands';
/* ----------------------------------------------------------------------------
 * Copyright (c) 2024 OpenWebGAL
 * Modified from https://github.com/TypeFox/monaco-languageclient/blob/main/
 * packages/examples/src/bare/client.ts
 *
 * Copyright (c) 2024 TypeFox and others.
 * Licensed under the MIT License. See License.txt in the project root for
 * license information.
 * ------------------------------------------------------------------------- */
import * as vscode from 'vscode';
import * as monaco from 'monaco-editor';
import { initServices } from 'monaco-languageclient/vscode/services';
import getThemeServiceOverride from '@codingame/monaco-vscode-theme-service-override';
import getTextmateServiceOverride from '@codingame/monaco-vscode-textmate-service-override';
import { MonacoLanguageClient } from 'monaco-languageclient';
import { WebSocketMessageReader, WebSocketMessageWriter, toSocket } from 'vscode-ws-jsonrpc';
import { CloseAction, ErrorAction, MessageTransports } from 'vscode-languageclient';
import { useWorkerFactory } from 'monaco-editor-wrapper/workerFactory';
import getConfigurationServiceOverride, {
  updateUserConfiguration,
} from '@codingame/monaco-vscode-configuration-service-override';
import './extension';
import { getWsUrl } from '@/utils/getWsUrl';
import useEditorStore from '@/store/useEditorStore';

let initialized = false;
const commandsWithoutContent = new Set(['end', 'pixiInit', 'showVars']);
const initialRetryDelay = 500;
const maximumRetryDelay = 8000;

export const configureMonacoWorkers = async () => {
  useWorkerFactory();
};

export const runClient = async () => {
  if (initialized) {
    return Promise.resolve();
  }
  initialized = true;

  await initServices({
    serviceConfig: {
      userServices: {
        ...getThemeServiceOverride(),
        ...getTextmateServiceOverride(),
        ...getConfigurationServiceOverride(),
      },
      debugLogging: true,
    },
  });

  const applyEditorConfig = () => {
    const isDarkMode = useEditorStore.getState().isDarkMode;
    updateUserConfiguration(`{
      "workbench.colorTheme": "${isDarkMode ? "WebGAL Black" : "WebGAL White"}",
      "editor.semanticHighlighting.enabled": "configuredByTheme",
      "editor.fontFamily": "${useEditorStore.getState().editorFontFamily}",
      "editor.fontSize": ${useEditorStore.getState().editorFontSize}
    }`);
  };

  // 初始调用
  applyEditorConfig();

  // 监听 isDarkMode 变化
  useEditorStore.subscribe((state) => {
    applyEditorConfig();
  });

  monaco.languages.register({
    id: 'webgal',
    extensions: ['.txt'],
    aliases: ['WebGAL', 'WebGAL Script'],
    mimetypes: ['application/webgalscript'],
  });

  initWebSocketAndStartClient(getWsUrl('api/lsp2'));
};

const sendBasePathToLSP = (client: MonacoLanguageClient, gameName: string) => {
  return client.sendRequest('textDocument/setBasePath', { basePath: `games/${gameName}/game/` });
};

export const initWebSocketAndStartClient = (url: string) => {
  const state = {
    ready: false,
    disposed: false,
    socket: undefined as WebSocket | undefined,
    client: undefined as MonacoLanguageClient | undefined,
    retry: undefined as number | undefined,
    delay: initialRetryDelay,
  };
  (globalThis as typeof globalThis & { BeifengScriptCompletion?: typeof state }).BeifengScriptCompletion = state;

  const commandNames = Object.keys(commandType)
    .filter(name => Number.isNaN(Number(name)) && name !== 'comment' && name !== 'none')
    .map(name => name === 'video' ? 'playVideo' : name === 'pixi' ? 'pixiPerform' : name)
    .concat([...extendedStageCommands]);
  monaco.languages.registerCompletionItemProvider('webgal', {
    provideCompletionItems(model, position) {
      const before = model.getLineContent(position.lineNumber).slice(0, position.column - 1);
      if (!/^\s*[A-Za-z_]*$/.test(before)) return { suggestions: [] };
      const word = model.getWordUntilPosition(position);
      const range = new monaco.Range(position.lineNumber, word.startColumn, position.lineNumber, word.endColumn);

      return {
        suggestions: commandNames
          .filter((name) => extendedStageCommands.has(name)
            ? hasExtendedStageFeatures() && (!state.ready || name === 'setCamera' || name === 'setLighting')
            : !state.ready)
          .map((name) => ({
            label: name,
            kind: monaco.languages.CompletionItemKind.Function,
            insertText: name + (commandsWithoutContent.has(name) ? ';' : ':'),
            range,
            detail: name === 'setCamera' || name === 'setLighting' ? '二改演出命令' : 'WebGAL 命令',
          })),
      };
    },
  });

  const stop = (client: MonacoLanguageClient | undefined) => {
    if (client) void Promise.resolve().then(() => client.stop()).catch(() => {});
  };
  const basePath = () => {
    if (state.ready && state.client) {
      void Promise.resolve(sendBasePathToLSP(state.client, useEditorStore.getState().subPage)).catch(() => {});
    }
  };
  useEditorStore.subscribe((current, previous) => {
    if (current.subPage !== previous.subPage) basePath();
  });

  function schedule(socket: WebSocket) {
    if (state.disposed || state.socket !== socket) return;
    state.ready = false;
    const client = state.client;
    state.client = undefined;
    stop(client);
    if (state.retry !== undefined) return;
    const delay = state.delay;
    state.delay = Math.min(maximumRetryDelay, delay * 2);
    state.retry = window.setTimeout(() => {
      state.retry = undefined;
      connect();
    }, delay);
    try { if (socket.readyState < WebSocket.CLOSING) socket.close(); } catch {}
  }

  function connect() {
    if (state.disposed || !url) return;
    const webSocket = new WebSocket(url);
    state.socket = webSocket;
    webSocket.addEventListener('error', () => schedule(webSocket));
    webSocket.addEventListener('close', () => schedule(webSocket));
    webSocket.addEventListener('open', () => {
      if (state.disposed || state.socket !== webSocket) {
        webSocket.close();
        return;
      }
      const socket = toSocket(webSocket);
      const client = createLanguageClient({
        // @ts-ignore
        reader: new WebSocketMessageReader(socket),
        // @ts-ignore
        writer: new WebSocketMessageWriter(socket),
      });
      state.client = client;
      client.onRequest('textDocument/completion', () =>
        vscode.commands.executeCommand('editor.action.triggerSuggest', { auto: true }));

      void Promise.resolve(client.start()).then(() => {
        if (state.disposed || state.socket !== webSocket || state.client !== client) {
          stop(client);
          return;
        }
        state.ready = true;
        state.delay = initialRetryDelay;
        basePath();
      }, () => schedule(webSocket));
    });
  }

  const dispose = () => {
    if (state.disposed) return;
    state.disposed = true;
    state.ready = false;
    window.clearTimeout(state.retry);
    state.retry = undefined;
    const client = state.client;
    state.client = undefined;
    stop(client);
    try { state.socket?.close(); } catch {}
  };
  window.addEventListener('pagehide', dispose, { once: true });
  connect();
  return state.socket;
};

export const createLanguageClient = (transports: MessageTransports): MonacoLanguageClient => {
  return new MonacoLanguageClient({
    name: 'Sample Language Client',
    clientOptions: {
      // use a language id as a document selector
      documentSelector: ['webgal'],
      // disable the default error handler
      errorHandler: {
        error: () => ({ action: ErrorAction.Continue }),
        closed: () => ({ action: CloseAction.DoNotRestart, handled: true }),
      },
    },
    // create a language client connection from the JSON RPC connection on demand
    connectionProvider: {
      get: () => {
        return Promise.resolve(transports);
      },
    },
  });
};
