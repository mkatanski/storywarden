import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Injectable } from '@nestjs/common';
import YAML from 'yaml';
import { DatabaseOptions } from '@storywarden/core/database';
import type { CampaignPolicy } from '../domain/policy/policy.types';
import { CampaignPolicyFiles } from '../application/ports/campaign-policy-files.port';
import { buildCampaignDir, ensureCampaignPolicyFile } from './campaign-files';
import { loadCampaignPolicy } from './campaign-policy.loader';

/**
 * The policy files in each campaign's folder of the data directory, the folder of the database
 * file. Each call checks the campaign id before it builds a path from it.
 */
@Injectable()
export class FileSystemCampaignPolicyFiles extends CampaignPolicyFiles {
  private readonly dataDir: string;

  constructor(database: DatabaseOptions) {
    super();
    this.dataDir = path.dirname(database.file);
  }

  override read(campaignId: string, version: number): CampaignPolicy {
    return loadCampaignPolicy({
      campaignDir: pathToFileURL(buildCampaignDir(this.dataDir, campaignId)),
      version
    });
  }

  override write(campaignId: string, policy: CampaignPolicy): void {
    const policyDir = path.join(buildCampaignDir(this.dataDir, campaignId), 'policy');
    const policyFile = path.join(policyDir, `policy.v${policy.version}.yaml`);

    fs.mkdirSync(policyDir, { recursive: true });
    fs.writeFileSync(policyFile, YAML.stringify(policy), 'utf8');
  }

  override ensureDefault(campaignId: string, defaults: { locale: string; version: number }): void {
    ensureCampaignPolicyFile({
      campaignDir: buildCampaignDir(this.dataDir, campaignId),
      ...defaults
    });
  }
}
