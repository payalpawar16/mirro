package com.mirro.common;

import org.springframework.http.HttpStatus;

/** Throw this anywhere to return an HTTP error with a readable message. */
public class ApiException extends RuntimeException {

    private final HttpStatus status;

    public ApiException(HttpStatus status, String message) {
        super(message);
        this.status = status;
    }

    public HttpStatus getStatus() {
        return status;
    }
}
