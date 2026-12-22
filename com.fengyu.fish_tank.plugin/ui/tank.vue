<template>
  <v-container>
    <v-card prepend-icon="mdi-fish" :title="$t('Tank.Title')">
      <v-card-text>
        <v-select
          v-model="modelValue.data.theme"
          :items="themes"
          :label="$t('Tank.UI.theme')"
          hide-details
        ></v-select>
        <div class="text-caption mt-2">{{ $t('Tank.UI.themeHint') }}</div>
      </v-card-text>
    </v-card>
  </v-container>
</template>

<script>
export default {
  props: {
    modelValue: { type: Object, required: true },
  },
  emits: ['update:modelValue'],
  data() {
    return {
      themes: [
        { title: 'Classic aquarium', value: 'classic' },
        { title: 'Cyber neon', value: 'cyber' },
        { title: 'Auto: classic mornings, cyber from noon', value: 'auto' },
      ],
    };
  },
  mounted() {
    // Keys created before this field existed have data {}.
    if (!this.modelValue.data.theme) this.modelValue.data.theme = 'classic';
  },
};
</script>
