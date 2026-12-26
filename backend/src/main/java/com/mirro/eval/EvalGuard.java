package com.mirro.eval;

import com.mirro.common.ApiException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

/**
 * The evaluation endpoints are test hooks. They exist only when EVAL_ENABLED=true,
 * which is set on the deployment used for testing and nowhere else.
 * When off, they answer 404 as if they did not exist.
 */
@Component
public class EvalGuard {

    private final boolean enabled;

    public EvalGuard(@Value("${mirro.eval.enabled:false}") boolean enabled) {
        this.enabled = enabled;
    }

    public void require() {
        if (!enabled) {
            throw new ApiException(HttpStatus.NOT_FOUND, "Not found");
        }
    }
}
