export const VERSION = '1.1.1';
export const PRODUCT_NAME = 'NGA 安价统计';
export const GENERATOR = `${PRODUCT_NAME} v${VERSION}`;

/** NGA 只读帖子支持的域名（用于校验用户输入与生成链接）。 */
export const NGA_HOSTS = [
  'bbs.nga.cn',
  'ngabbs.com',
  'nga.178.com',
  'g.nga.cn',
  'nga.donews.com',
  'bbs.ngacn.cc',
  'nga.ngacn.cc',
  'ngacn.cc',
];

export const DEFAULT_BASE_URL = 'https://bbs.nga.cn';
export const BEIJING_OFFSET_SECONDS = 8 * 3600;
export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 20;
export const MAX_PAGES_LIMIT = 5000;
export const MAX_CONTENT_CHARS = 20000;

export const DEFAULT_CONFIG = Object.freeze({
  includeOp: true,
  hostUid: '',
  resultAuthors: 'host',
  dedupe: true,
  weighting: true,
  matchMode: 'standard',
  customPattern: '',
  maxPages: 800,
  requestDelayMs: 300,
  timeoutMs: 20000,
  retries: 2,
});

export const RESULT_AUTHOR_MODES = Object.freeze(['host', 'all', 'none']);
export const MATCH_MODES = Object.freeze(['standard', 'strict', 'custom']);
