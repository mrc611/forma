package axes

// speaks reports whether a voice actually contributes a direction.
func speaks(voice Voice) bool {
	switch voice.Source {
	case SourceExperience:
		return voice.State == "voice"
	case SourceTest:
		return voice.State == "low" || voice.State == "high"
	case SourceSymbolic:
		return voice.State == "emphasized"
	default:
		return false
	}
}

// axisStatus derives the status from the voices with the priority from §3.6:
// situational, diverge, converge, single, no_data.
func axisStatus(voices []Voice) Status {
	if len(voices) > 0 && voices[0].State == "situational" {
		return StatusSituational
	}
	directions := make([]Pole, 0, len(voices))
	for _, voice := range voices {
		if speaks(voice) && voice.Pole != nil {
			directions = append(directions, *voice.Pole)
		}
	}
	if len(directions) == 0 {
		return StatusNoData
	}
	if len(directions) == 1 {
		return StatusSingle
	}
	first := directions[0]
	for _, direction := range directions[1:] {
		if direction != first {
			return StatusDiverge
		}
	}
	return StatusConverge
}

// axisChips returns the confirmation marks. "confirmed_by_you" requires the
// test and experience voices to agree; symbolic agreement/difference is shown
// next to that confirmation, never on its own.
func axisChips(voices []Voice) []string {
	chips := make([]string, 0, 2)
	if len(voices) != 3 {
		return chips
	}
	experience, test, symbolic := voices[0], voices[1], voices[2]
	confirmed := speaks(experience) && experience.Pole != nil &&
		speaks(test) && test.Pole != nil &&
		*experience.Pole == *test.Pole
	if !confirmed {
		return chips
	}
	chips = append(chips, "confirmed_by_you")
	if speaks(symbolic) && symbolic.Pole != nil {
		if *symbolic.Pole == *experience.Pole {
			chips = append(chips, "symbolic_agrees")
		} else {
			chips = append(chips, "symbolic_differs")
		}
	}
	return chips
}

// buildOffer creates the structured "Проверить" suggestion. The text itself
// is not invented: §4.3 is missing, so the offer carries planned status and
// the blocker instead of user-facing wording.
func buildOffer(axis Axis, status Status, voices []Voice) *Offer {
	if status == StatusNoData || status == StatusSituational {
		return nil
	}
	basis := make([]BasisVoice, 0, len(voices))
	var direction *Pole
	for _, voice := range voices {
		if !speaks(voice) || voice.Pole == nil {
			continue
		}
		pole := *voice.Pole
		basis = append(basis, BasisVoice{Source: voice.Source, Pole: &pole})
		if direction == nil {
			direction = &pole
		}
	}
	if len(basis) == 0 {
		return nil
	}
	offer := &Offer{
		Axis:       axis.ID,
		Basis:      basis,
		TextStatus: OfferTextStatusPlanned,
		BlockedBy:  OfferTextBlockedBy,
	}
	if status == StatusDiverge {
		offer.Template = "axis.diverge"
		return offer
	}
	if direction == nil {
		return nil
	}
	pole := *direction
	offer.Template = "axis." + axis.ID + "." + string(pole)
	offer.Pole = &pole
	return offer
}
