import { Injectable } from '@nestjs/common';
import {
  PromptBundles,
  type PromptBundle,
  type PromptBundleRequest
} from '../application/ports/prompt-bundles.port';
import { resolvePromptBundle } from './prompt-bundle.loader';

/** The prompt bundles in the campaign's folder and the pinned module's `prompts/`. */
@Injectable()
export class FileSystemPromptBundles extends PromptBundles {
  override resolve(request: PromptBundleRequest): PromptBundle {
    return resolvePromptBundle(request);
  }
}
