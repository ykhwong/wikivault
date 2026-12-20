const Bottleneck = require("bottleneck");
const CONFIG = require('../config');
const { serverLogger } = require('../config/logger');
const { APIError, redactUrl, sanitizeResponseData, readErrorResponseData } = require('./errors');

// --- Single Gemini API key, one Bottleneck limiter per model ---
const apiKey = CONFIG.API.KEY;
if (apiKey.includes(',')) {
  throw new Error(
    'Only one Gemini API key is supported: set GEMINI_API_KEY to a single key (no commas).'
  );
}
if (!apiKey) {
  serverLogger.warn('GEMINI_API_KEY is not set: Gemini requests will fail.');
}

const {
  MIN_INTERVAL_MS,
  MAX_CONCURRENT,
  MAX_RETRIES,
  RETRY_BASE_DELAY_MS,
  RETRY_MAX_DELAY_MS
} = CONFIG.GEMINI;

// Gemini answers these when the quota is used up (429) or the model is overloaded (503).
// Both come back before any of the response is streamed, so the request can be sent again.
const RETRYABLE_STATUSES = new Set([429, 503]);

const limiters = new Map();

function getLimiter(model) {
  if (!limiters.has(model)) {
    limiters.set(model, new Bottleneck({
      minTime: MIN_INTERVAL_MS,
      maxConcurrent: MAX_CONCURRENT > 0 ? MAX_CONCURRENT : null // 0 = no limit
    }));
  }
  return limiters.get(model);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function retryDelayMs(err, attempt) {
  const retryAfter = parseInt(err.response?.headers?.['retry-after'], 10);
  if (Number.isInteger(retryAfter) && retryAfter >= 0) {
    return Math.min(retryAfter * 1000, RETRY_MAX_DELAY_MS);
  }
  const backoff = RETRY_BASE_DELAY_MS * 2 ** attempt;
  const jitter = Math.random() * RETRY_BASE_DELAY_MS;
  return Math.min(backoff + jitter, RETRY_MAX_DELAY_MS);
}

/**
 * model: a name for the Gemini model, e.g. 'translate' or 'create'; requests to the
 *        same model share one limiter, different models never wait for each other.
 * requestFn: (apiKey: string) => Promise<AxiosResponse>
 */
async function requestWithRateLimiting(model, requestFn) {
  if (!apiKey) throw new APIError('Gemini API key not configured', 500);
  const limiter = getLimiter(model);

  for (let attempt = 0; ; attempt++) {
    try {
      return await limiter.schedule(() => requestFn(apiKey));
    } catch (err) {
      const status = err.response?.status;
      if (RETRYABLE_STATUSES.has(status) && attempt < MAX_RETRIES) {
        const delay = retryDelayMs(err, attempt);
        serverLogger.warn('Gemini request will be retried', {
          model,
          status,
          attempt: attempt + 1,
          maxRetries: MAX_RETRIES,
          delayMs: Math.round(delay)
        });
        err.response?.data?.destroy?.(); // drop the unread error stream before retrying
        await sleep(delay);
        continue;
      }
      await logRequestError(model, attempt, err);
      throw err;
    }
  }
}

async function logRequestError(model, attempt, err) {
  const logData = {
    model,
    attempts: attempt + 1,
    message: err.message,
    code: err.code,
    responseStatus: err.response?.status,
    responseData: sanitizeResponseData(err.response?.data),
    stack: err.stack
  };

  // API 응답 오류인 경우 상세 정보를 로그에 남김
  if (err.response) {
    // 응답 데이터에서 실제 오류 메시지 읽기
    const errorResponseData = await readErrorResponseData(err.response?.data);
    logData.geminiApiError = {
      status: err.response?.status,
      statusText: err.response?.statusText,
      headers: err.response?.headers,
      errorMessage: errorResponseData,
      errorDetails: typeof errorResponseData === 'object' ? errorResponseData : { rawMessage: errorResponseData },
      requestUrl: redactUrl(err.config?.url),
      requestMethod: err.config?.method
    };
    serverLogger.error('Gemini API Error in requestWithRateLimiting:', logData);
  } else {
    serverLogger.error('Error in requestWithRateLimiting:', logData);
  }
}

// Per model: requests waiting for a slot and requests waiting for Gemini's first response
function getQueueStatus() {
  const status = {};
  for (const [model, limiter] of limiters) {
    const counts = limiter.counts();
    status[model] = {
      queued: counts.RECEIVED + counts.QUEUED,
      running: counts.RUNNING + counts.EXECUTING
    };
  }
  return status;
}

module.exports = {
  requestWithRateLimiting,
  getQueueStatus
};
