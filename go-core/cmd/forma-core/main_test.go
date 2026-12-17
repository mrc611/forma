package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/mrc611/forma/core/axes"
)

func serve(method, path, body string) *httptest.ResponseRecorder {
	request := httptest.NewRequest(method, path, strings.NewReader(body))
	recorder := httptest.NewRecorder()
	newMux().ServeHTTP(recorder, request)
	return recorder
}

func TestHealthz(t *testing.T) {
	recorder := serve(http.MethodGet, "/healthz", "")
	if recorder.Code != http.StatusOK {
		t.Fatalf("status = %d", recorder.Code)
	}
	var body map[string]any
	if err := json.Unmarshal(recorder.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if body["status"] != "ok" || body["version"] != axes.Version {
		t.Errorf("body = %v", body)
	}
}

func TestRegistryEndpoint(t *testing.T) {
	recorder := serve(http.MethodGet, "/registry", "")
	if recorder.Code != http.StatusOK {
		t.Fatalf("status = %d", recorder.Code)
	}
	var body struct {
		MappingStatus string              `json:"mapping_status"`
		Axes          []axes.RegistryAxis `json:"axes"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if body.MappingStatus != axes.MappingStatus || len(body.Axes) != 5 {
		t.Errorf("registry = %q, %d axes", body.MappingStatus, len(body.Axes))
	}
}

func TestEvaluateEndpoint(t *testing.T) {
	payload := `{"test":{"answers":{"con_1":5,"con_2":5,"con_3":1,"con_4":1}},"cards":[]}`
	recorder := serve(http.MethodPost, "/evaluate", payload)
	if recorder.Code != http.StatusOK {
		t.Fatalf("status = %d: %s", recorder.Code, recorder.Body.String())
	}
	var result axes.Result
	if err := json.Unmarshal(recorder.Body.Bytes(), &result); err != nil {
		t.Fatal(err)
	}
	if len(result.Axes) != 5 || result.Axes[0].Status != axes.StatusSingle {
		t.Errorf("axes = %d, first status = %q", len(result.Axes), result.Axes[0].Status)
	}
}

func TestEvaluateRejectsInvalidJSON(t *testing.T) {
	recorder := serve(http.MethodPost, "/evaluate", "{")
	if recorder.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, want 400", recorder.Code)
	}
}

func TestEvaluateRejectsInvalidPortrait(t *testing.T) {
	recorder := serve(http.MethodPost, "/evaluate", `{"portrait":{`)
	if recorder.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, want 400", recorder.Code)
	}
}

func TestMethodNotAllowed(t *testing.T) {
	recorder := serve(http.MethodGet, "/evaluate", "")
	if recorder.Code != http.StatusMethodNotAllowed {
		t.Fatalf("status = %d, want 405", recorder.Code)
	}
}
