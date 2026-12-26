package com.mirro.sync;

import com.mirro.common.ApiException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientResponseException;

import java.net.http.HttpClient;
import java.time.Duration;
import java.util.UUID;

/**
 * Talks to the sync server's private HTTP API.
 * The API never edits board objects itself: it asks the sync server, which applies the change to
 * the same live Yjs document the browsers use. That way browsers see the change at once and it is
 * saved like any other edit. The shared secret header keeps this API closed to everyone else.
 */
@Component
public class SyncClient {

    private final RestClient http;

    public SyncClient(@Value("${mirro.sync.internal-url}") String baseUrl,
                      @Value("${mirro.sync.internal-secret}") String secret) {
        // HTTP/1.1 only, and the JDK client because it supports PATCH.
        HttpClient client = HttpClient.newBuilder()
                .version(HttpClient.Version.HTTP_1_1)
                .connectTimeout(Duration.ofSeconds(5))
                .build();
        JdkClientHttpRequestFactory factory = new JdkClientHttpRequestFactory(client);
        factory.setReadTimeout(Duration.ofSeconds(20));
        this.http = RestClient.builder()
                .baseUrl(baseUrl)
                .requestFactory(factory)
                .defaultHeader("x-internal-secret", secret)
                .build();
    }

    /**
     * Calls the sync server for one board's objects and returns its JSON answer unchanged.
     * Success (any 2xx) is answered with 200; errors keep the sync server's status and message.
     */
    public ResponseEntity<String> call(HttpMethod method, UUID boardId, String objectId, String jsonBody) {
        String path = "/internal/boards/" + boardId + "/objects" + (objectId == null ? "" : "/" + objectId);
        try {
            RestClient.RequestBodySpec spec = http.method(method).uri(path);
            if (jsonBody != null) {
                spec = spec.contentType(MediaType.APPLICATION_JSON).body(jsonBody);
            }
            ResponseEntity<String> answer = spec.retrieve().toEntity(String.class);
            return ResponseEntity.ok().contentType(MediaType.APPLICATION_JSON).body(answer.getBody());
        } catch (RestClientResponseException e) {
            return ResponseEntity.status(e.getStatusCode())
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(e.getResponseBodyAsString());
        } catch (ResourceAccessException e) {
            throw new ApiException(HttpStatus.BAD_GATEWAY, "The sync server is not reachable");
        }
    }
}
